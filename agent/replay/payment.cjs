// Fictional payment gateway. Every call records a new payment.
function checkout(charge) {
  const orders = new Map()

  return function pay(orderId, amount) {
    const existing = orders.get(orderId)
    if (existing) {
      if (existing.amount !== amount) {
        return Promise.reject(new Error('Amount differs from the original order amount'))
      }
      return existing.payment
    }

    // Register the payment before calling the gateway, even if it throws.
    const payment = Promise.resolve()
      .then(() => charge(orderId, amount))
      .catch(error => {
        orders.delete(orderId)
        throw error
      })
    orders.set(orderId, {amount, payment})
    return payment
  }
}
module.exports = {checkout}
