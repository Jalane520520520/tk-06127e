// Stop only this project's test driver; leave the button and other scripts alone.
engines.all().forEach(function(e){
 if(String(e.getSource())==='/sdcard/脚本/yibudian/verify_driver.js') e.forceStop();
});
