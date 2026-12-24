// Disk-backed diagnostic batches. One writer and one uploader; no sending logic.
// io uses basenames inside one dedicated directory, never arbitrary paths.
function createDiagnosticSpool(io, meta, limits) {
  limits = limits || {};
  var maxBytes = limits.maxBytes || 2000000, maxBatch = limits.maxBatchBytes || 120000;
  var seq = 0, writing = null;
  if (!/^[a-zA-Z0-9_-]+$/.test(meta.session)) throw Error('session');
  function valid(b) {
    return b && typeof b.log === 'string' && typeof b.session === 'string' &&
      /^[a-z0-9]{8,32}$/.test(b.dev) && typeof b.build === 'string' &&
      typeof b.ver === 'string' && b.seq > 0;
  }
  function pending() { return io.list().filter(function(n){return /\.json$/.test(n);}).sort(); }
  // A complete temporary file left before rename is recoverable. Incomplete files stay visible.
  io.list().filter(function(n){return /\.tmp$/.test(n);}).forEach(function(n){
    try {
      var b = JSON.parse(io.read(n)), dest = n.slice(0,-4) + '.json';
      if (valid(b) && io.list().indexOf(dest) < 0) io.rename(n,dest);
    } catch(ignored) {}
  });
  io.list().forEach(function(n){
    try { var b=JSON.parse(io.read(n)); if(b.session===meta.session)seq=Math.max(seq,Number(b.seq)||0); }catch(ignored){}
  });
  function add(log, lost) {
    var b = {};
    Object.keys(meta).forEach(function(k){b[k]=meta[k];});
    b.seq=writing ? writing.seq : seq+1; b.kind='diagnostic'; b.lost=lost; b.log=log;
    var text=JSON.stringify(b);
    // Conservative UTF-8 bound (each UTF-16 code unit needs at most 3 bytes).
    if(text.length*3>maxBatch)throw Error('batch oversized');
    var base=meta.session+'_'+('0000000000'+b.seq).slice(-10);
    var names=io.list(), existing=names.indexOf(base+'.tmp')>=0;
    if(names.indexOf(base+'.json')>=0 || (existing && !writing))throw Error('batch collision');
    var used=0;names.forEach(function(n){used+=io.size(n);});
    if(used-(existing?io.size(base+'.tmp'):0)+text.length*3>maxBytes)throw Error('spool full');
    // A retained writer batch retries the same slot, never fills disk with copies.
    if(!writing)writing={seq:b.seq};
    io.write(base+'.tmp',text);
    if(!io.rename(base+'.tmp',base+'.json'))throw Error('rename failed');
    seq=b.seq;writing=null;
    return {session:b.session,seq:b.seq};
  }
  function sendOne(post) {
    var names=pending(); if(!names.length)return {status:'empty'};
    var name=names[0], b;
    try {b=JSON.parse(io.read(name));if(!valid(b))throw Error('invalid');}
    catch(e){var moved=io.rename(name,name+'.bad');return {status:'corrupt',file:name,quarantined:!!moved};}
    try {
      var r=post(b);
      if(!r || r.statusCode!==200 || !r.body || r.body.ok!==true)return {status:'retry',session:b.session,seq:b.seq};
      if(!io.remove(name))return {status:'ack_remove_failed',session:b.session,seq:b.seq};
      return {status:'acked',session:b.session,seq:b.seq};
    } catch(e) {return {status:'retry',session:b.session,seq:b.seq};}
  }
  return {add:add,pending:pending,sendOne:sendOne};
}
if(typeof module!=='undefined')module.exports=createDiagnosticSpool;
