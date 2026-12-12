// Browser bundle entry. Build with firebase 12.19.0 and esbuild 0.27.7:
// esbuild sdk.js --bundle --format=esm --minify --legal-comments=eof --outfile=../vendor/circle-firebase.js
import {initializeApp} from 'firebase/app';
import {initializeAuth,indexedDBLocalPersistence,browserLocalPersistence,signInAnonymously} from 'firebase/auth';
import {getDatabase} from 'firebase/database';
export {ref,child,set,get,remove,push,onValue,onChildAdded,serverTimestamp,onDisconnect} from 'firebase/database';

// Firebase Web identifiers are public. All access is enforced by database.rules.json.
const app=initializeApp({
  apiKey:"AIzaSyCOgI7IJP1OhGsVgmTs-jPEFhyeY-swfVI",
  projectId:"yulia-pavlova-circle",
  appId:"1:509813254972:web:a7819d17745cc16f144c39",
  databaseURL:"https://yulia-pavlova-circle-default-rtdb.europe-west1.firebasedatabase.app"
},'pavlova-circle');
const auth=initializeAuth(app,{persistence:[indexedDBLocalPersistence,browserLocalPersistence]});
let pending;
export async function identity(){
  await auth.authStateReady();
  if(!auth.currentUser) {
    pending ||= signInAnonymously(auth).finally(()=>{pending=null});
    await pending;
  }
  return {uid:auth.currentUser.uid,db:getDatabase(app)};
}
