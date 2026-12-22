const test=require('node:test')
const assert=require('node:assert/strict')
const {page}=require('./site.cjs')
const {status,headers,body}=page()
test('homepage content is preserved',()=>{
  assert.equal(status,200)
  assert.ok(body.includes('<h1>Studio</h1><p>Design reviews, every Friday.</p>'))
})
test('response uses UTF-8 HTML',()=>assert.equal(headers['Content-Type'],'text/html; charset=utf-8'))
test('content policy limits resources to this site',()=>{
  const directives=headers['Content-Security-Policy'].split(';').map(s=>s.trim())
  assert.ok(directives.includes("default-src 'self'"))
  assert.ok(directives.includes("base-uri 'none'"))
})
test('framing is disabled by policy',()=>{
  assert.ok(headers['Content-Security-Policy'].split(';').map(s=>s.trim()).includes("frame-ancestors 'none'"))
})
test('content type sniffing is disabled',()=>assert.equal(headers['X-Content-Type-Options'],'nosniff'))
test('referrer policy omits the URL',()=>assert.equal(headers['Referrer-Policy'],'no-referrer'))
