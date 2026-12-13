// Run with node --test tests/circle-review.test.cjs
const assert = require('node:assert/strict');
const test = require('node:test');
global.window = {};
require('../igra/circle-review.js');

function review(answers, extra = {}) {
  return window.circleReview({
    name: 'Тест',
    answers: answers.map((answer, i) => ({ answer, round: i + 1, question: 'Я боюсь…' })),
    ...extra,
  }, {});
}
const text = (rows) => rows.flat().join('\n');
test('one line, two independent examples and a related consultation', () => {
  const result = review(['Я хочу сказать нет', 'На работе молчу', 'С близкими уступаю', 'Я люблю отдых']);
  for (const section of [result.internal, result.speech]) {
    assert.equal(section.filter(([h]) => h === 'Главная линия разбора').length, 1);
    assert.match(section[0][1], /сказать о своём/);
    assert.match(text(section), /Возможное противоречие/);
    assert.match(text(section), /вслух несколько ответов/);
    assert.doesNotMatch(text(section), /выспаться|отдых/);
  }
});
test('a single contradictory statement does not count as repetition', () => {
  const r = review(['Хочу открыть своё дело, но всё откладываю']);
  assert.match(text(r.speech), /первый шаг пока откладывается/);
  assert.doesNotMatch(text(r.speech), /Что повторяется/);
});
test('private context can guide the host without leaking into group reading', () => {
  const r = review([], {
    query: 'Хочу больше зарабатывать',
    answers: [{answer:'Я люблю рисовать акварелью', round:1, reflection:'Боюсь назвать цену клиенту'}],
    final: {noticed:'Снижаю цену', step:'Напишу заказчику'},
  });
  assert.match(r.internal[0][1], /разговоре о цене/);
  assert.match(text(r.internal), /Напишу заказчику/);
  assert.doesNotMatch(text(r.speech), /заказчику|цену|зарабатывать|деньг|оплат/);
});
test('skip, negative statements, duplicate answers and safety', () => {
  assert.equal(review(['Пропущено', 'Не знаю']).invite, false);
  assert.doesNotMatch(text(review(['Хочу говорить о себе', 'Я больше не молчу']).speech), /Возможное противоречие/);
  assert.doesNotMatch(text(review(['На работе молчу', 'На работе молчу.']).speech), /Что повторяется/);
  const r = review(['Я хочу поменять работу'], {final:{noticed:'Мне угрожает человек'}});
  assert.equal(r.invite, false);
  assert.deepEqual(r.speech, []);
});
