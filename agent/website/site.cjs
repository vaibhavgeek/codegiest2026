// Local sample site. The handler is exercised in memory without opening a port.
function page(){
  return {
    status:200,
    headers:{'Content-Type':'text/html; charset=utf-8'},
    body:'<!doctype html><html lang="en"><title>Studio</title><h1>Studio</h1><p>Design reviews, every Friday.</p></html>'
  }
}
module.exports={page}
