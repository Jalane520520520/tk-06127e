// TEST ONLY: run only after operator confirms File Transfer. Never part of client app.
let MM='com.tencent.mm', BASE='V12-'+Date.now()+'-', N=10;
let clock=android.os.SystemClock;
let OUT='/sdcard/Download/ybd_verify.json';
let results=[];
function snapshot(){
 let r=auto.service.getRootInActiveWindow(), out=[];
 function walk(n){ if(!n)return; let b=new android.graphics.Rect();n.getBoundsInScreen(b);
 out.push({id:String(n.getViewIdResourceName()||''),text:String(n.getText()||''),desc:String(n.getContentDescription()||''),top:b.top,bottom:b.bottom});
 for(let j=0;j<n.getChildCount();j++)walk(n.getChild(j)); }
 walk(r);return out;
}
for(let i=0;i<N;i++){
 let row={tag:BASE+i};
 try{
  let panel=descMatches(/^(Keyboard|键盘)$/).packageName(MM).findOnce();if(panel){back();sleep(650);}
  let et=className('EditText').packageName(MM).findOnce();if(!et)throw 'not in chat';
  et.setText(row.tag);sleep(150);
  let send=textMatches(/^(Send|发送)$/).packageName(MM).findOnce();if(!send)throw 'no Send';send.click();sleep(900);
  row.before=snapshot();files.write(OUT,JSON.stringify(results.concat([row])));
  // adb host sends the floating-button tap after seeing this marker file.
  files.write('/sdcard/Download/ybd_ready',String(i));
  let start=Date.now();while(!files.exists('/sdcard/Download/ybd_go')){if(Date.now()-start>20000)throw 'host timeout';sleep(25);}
  files.remove('/sdcard/Download/ybd_go');
  // 不在动画期间遍历消息树，避免观察器干扰被测程序。
  sleep(800);
  if(descMatches(/^(Keyboard|键盘)$/).packageName(MM).findOnce()){back();sleep(700);}
  row.after=snapshot();
 }catch(e){row.error=String(e);results.push(row);files.write(OUT,JSON.stringify(results));break;}
 results.push(row);files.write(OUT,JSON.stringify(results));sleep(500);
}
files.write('/sdcard/Download/ybd_done','done');
