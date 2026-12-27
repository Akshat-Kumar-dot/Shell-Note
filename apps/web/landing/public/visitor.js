// What is known of the visitor before anything is drawn, so that nothing changes before their eyes: day or night, as
// they chose here or as their system has it, and whether they have opened a note in this browser before (the app keeps
// its open tabs under this name: apps/web/src/shell/state.ts). It stays in the browser: nothing is sent anywhere.
{
  const kept = (name) => {
    try {
      return localStorage.getItem(name)
    } catch {
      return null
    }
  }
  const sky = kept('sky')
  const page = document.documentElement.classList
  page.toggle('night', sky ? sky === 'night' : matchMedia('(prefers-color-scheme: dark)').matches)
  page.toggle('has-notes', kept('shellnote:open-notes') !== null)
}
