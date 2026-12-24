// AutoX 6.6.8 adapter. Call only from recorder writer/uploader threads.
// Config is an explicit local file; no credentials embedded in this module.
function diagnosticTransport(config, meta) {
  var dir=config.dir;
  if(!dir || !config.url || !config.token)throw Error('diagnostic config incomplete');
  files.ensureDir(dir+'/batch');
  var io={
    list:function(){return files.listDir(dir);},
    read:function(n){return String(files.read(dir+'/'+n));},
    write:function(n,s){files.write(dir+'/'+n,s);},
    rename:function(a,b){return files.rename(dir+'/'+a,b);},
    remove:function(n){return files.remove(dir+'/'+n);},
    size:function(n){return Number(new java.io.File(dir+'/'+n).length());}
  };
  var spool=createDiagnosticSpool(io,meta,{maxBytes:2000000,maxBatchBytes:120000});
  function upload() {
    return spool.sendOne(function(body){
      var response=http.postJson(config.url,body,{headers:{'X-Token':config.token}});
      if(!response)return null;
      var parsed;
      try{parsed=response.body.json();}catch(ignored){parsed=null;}
      return {statusCode:Number(response.statusCode),body:parsed};
    });
  }
  function drain() {
    var outcomes=[], deadline=Date.now()+2000;
    for(var i=0;i<16 && Date.now()<deadline;i++) {
      var outcome=upload();
      if(outcome.status==='empty')break;
      outcomes.push(outcome);
      if(outcome.status!=='acked' && !(outcome.status==='corrupt' && outcome.quarantined))break;
    }
    return outcomes;
  }
  // Deadline limits work between requests, not an already-blocked HTTP request.
  return {save:function(text,lost){return spool.add(text,lost);},upload:upload,drain:drain,pending:spool.pending};
}
