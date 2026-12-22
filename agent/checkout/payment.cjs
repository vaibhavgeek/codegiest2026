// Fictional payment gateway. Every call records a new payment.
function checkout(charge) {
  return async function pay(orderId, amount) {
    return charge(orderId, amount)
  }
}
module.exports = {checkout}
