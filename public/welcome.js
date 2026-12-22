// The answer only controls this panel. No storage, messages or network requests.
document.getElementById('no').addEventListener('click', () => {
  document.getElementById('retry').hidden = false
})
document.getElementById('yes').addEventListener('click', () => {
  window.location.replace('index.html')
})
