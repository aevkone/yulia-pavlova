<?php
// Short-lived mailboxes for the circle game. Hosts and guests encrypt on-device.
// Deploy only this file under /circle-link/ on pavlovajulia.ru (PHP >= 7.3).
ini_set('display_errors', '0');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
header('Vary: Origin');
function reply($status, $data = ['ok' => false]) {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_SLASHES);
    exit;
}
function isHexId($s, $length = 64) {
    return is_string($s) && strlen($s) === $length && preg_match('/\A[0-9a-f]+\z/', $s);
}

$method = $_SERVER['REQUEST_METHOD'];
if ($method === 'GET') {
    header('Content-Type: text/plain; charset=utf-8');
    echo 'В кругу с Юлей · Сервис связи доступен. Для входа в игру открой приглашение ведущей.';
    exit;
}
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
if (!in_array($origin, ['https://aevkone.github.io', 'https://pavlovajulia.ru'], true)) reply(403);
header('Access-Control-Allow-Origin: ' . $origin);
header('Access-Control-Allow-Methods: POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');
if ($method === 'OPTIONS') { http_response_code(204); exit; }
if ($method !== 'POST') reply(405);
if (strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '')[0])) !== 'text/plain') reply(415);
$raw = file_get_contents('php://input', false, null, 0, 68001);
if (strlen($raw) > 68000) reply(413);
$b = json_decode($raw, true, 6);
$op = $b['op'] ?? '';
$room = $b['room'] ?? '';
if (!in_array($op, ['open','lookup','poll','send'], true) ||
    !isHexId($room) || !isHexId($b['token'] ?? '', 32)) reply(400);
$auth = hash('sha256', $b['token']);
if ($op === 'open' && (!isHexId($b['pub'] ?? '', 130) || !isHexId($b['proof'] ?? ''))) reply(400);

// Private temp directory, never in the web root. No user-supplied path components.
umask(0077);
$dir = sys_get_temp_dir() . '/pavlova-circle-' . substr(hash('sha256', __FILE__), 0, 20);
if (!is_dir($dir) && !@mkdir($dir, 0700) && !is_dir($dir)) reply(503);
if (is_link($dir) || !is_writable($dir) || !realpath($dir)) reply(503);
$root = realpath($_SERVER['DOCUMENT_ROOT']);
if ($root && strpos(realpath($dir).DIRECTORY_SEPARATOR, $root.DIRECTORY_SEPARATOR) === 0) reply(503);
if (DIRECTORY_SEPARATOR === '/' && ((fileperms($dir) & 0077) ||
    (function_exists('posix_geteuid') && fileowner($dir) !== posix_geteuid()))) reply(503);
$now = time();
// All updates use one short lock. Atomic rename avoids partial mailboxes on interrupted writes.
$lock = fopen($dir . '/rooms.lock', 'c');
if (!$lock || !flock($lock, LOCK_EX)) reply(503);
$path = $dir . '/' . $room . '.json';
if ($op === 'open' || ($op === 'poll' && !empty($b['renew']))) {
    $count = 0;
    foreach (glob($dir . '/*.json') ?: [] as $old) {
        if (filemtime($old) < $now - 210) @unlink($old);
        else $count++;
    }
    if ($op === 'open' && $count >= 80 && !is_file($path)) reply(429);
}
function saveRoom($state) {
    global $path;
    $raw = json_encode($state, JSON_UNESCAPED_SLASHES);
    if (!$raw || strlen($raw) > 2097152) reply(429);
    $tmp = $path . '.tmp';
    if (file_put_contents($tmp, $raw) !== strlen($raw) || !rename($tmp, $path)) reply(503);
}
$r = is_file($path) ? json_decode(file_get_contents($path), true) : null;
if (($r['expiry'] ?? 0) <= $now) $r = null;
if ($op === 'open') {
    if ($r && !hash_equals($r['owner'], $auth)) reply(409);
    saveRoom(['owner'=>$auth, 'pub'=>$b['pub'], 'proof'=>$b['proof'], 'expiry'=>$now+180,
              'seq'=>0, 'packets'=>[]]);
    reply(200, ['ok'=>true]);
}
if (!$r) reply(404);
if ($op === 'lookup') reply(200, ['pub'=>$r['pub'], 'proof'=>$r['proof'], 'id'=>$auth]);
if ($r['pub'] !== ($b['epoch'] ?? '')) reply(409);
$host = hash_equals($r['owner'], $auth);
$me = $host ? 'host' : $auth;
$seen = $op === 'poll' ? ($b['seen'] ?? null) : 0;
if (!is_int($seen) || $seen < 0) reply(400);
$packets = [];
$out = [];
foreach ($r['packets'] as $p) {
    if ($p['until'] <= $now || ($p['to'] === $me && $p['seq'] <= $seen)) continue;
    $packets[] = $p;
    if ($op === 'poll' && $p['to'] === $me && count($out) < 32)
        $out[] = ['seq'=>$p['seq'], 'sender'=>$p['sender'], 'pub'=>$p['pub'], 'box'=>$p['box']];
}
$changed = count($packets) !== count($r['packets']);
$r['packets'] = $packets;
if ($op === 'poll') {
    if ($host && ($b['renew'] ?? false) === true) {
        $r['expiry'] = $now + 180;
        $changed = true;
    }
    if ($changed) saveRoom($r);
    reply(200, ['messages'=>$out]);
}
$to = $host ? ($b['to'] ?? '') : 'host';
$box = $b['box'] ?? '';
if (($host && !isHexId($to)) || (!$host && !isHexId($b['pub'] ?? '', 130)) ||
    !isHexId($b['uid'] ?? '', 32) || !is_string($box) || strlen($box) > 64000 ||
    !preg_match('/\A[A-Za-z0-9+\/]+=*\z/', $box)) reply(400);
foreach ($packets as $p) {
    if ($p['sender'] === $me && $p['uid'] === $b['uid']) reply(200, ['ok'=>true]);
}
if (count($packets) >= 300) reply(429);
$r['packets'][] = ['seq'=>++$r['seq'], 'to'=>$to, 'sender'=>$me, 'uid'=>$b['uid'],
                   'pub'=>$host ? '' : $b['pub'], 'box'=>$box, 'until'=>$now+75];
saveRoom($r);
reply(200, ['ok'=>true]);
