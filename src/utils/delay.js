function randomBetween(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function humanDelay() {
  const min = parseInt(process.env.CRAWL_DELAY_MIN) || 2000;
  const max = parseInt(process.env.CRAWL_DELAY_MAX) || 5000;
  return delay(randomBetween(min, max));
}

module.exports = { delay, randomBetween, humanDelay };
