const test = require('node:test')
const assert = require('node:assert/strict')
const {checkout} = require('./payment.cjs')

function gateway() {
  const charges = []
  const pay = checkout(async (id, amount) => {
    charges.push({id,amount})
    return 'receipt-' + charges.length
  })
  return {pay,charges}
}
test('a mobile retry returns the original receipt', async () => {
  const {pay,charges} = gateway()
  const original = await pay('order-1', 10)
  assert.equal(await pay('order-1', 10),original)
  assert.equal(charges.length,1)
})
test('simultaneous retries issue one charge', async () => {
  const {pay,charges} = gateway()
  await Promise.all([pay('order-2', 25),pay('order-2', 25)])
  assert.equal(charges.length,1)
})
test('separate orders can charge the same amount', async () => {
  const {pay,charges} = gateway()
  await pay('one',5)
  await pay('two',5)
  assert.equal(charges.length,2)
})
test('a rejected payment can be retried', async () => {
  let attempts = 0
  const pay = checkout(async () => {
    if (++attempts === 1) throw Error('Declined')
    return 'accepted'
  })
  await assert.rejects(pay('retry', 5),/Declined/)
  assert.equal(await pay('retry', 5),'accepted')
})
test('reject a different amount for the same order', async () => {
  const {pay,charges} = gateway()
  await pay('order-3', 10)
  await assert.rejects(pay('order-3', 20))
  assert.equal(charges.length,1)
})
