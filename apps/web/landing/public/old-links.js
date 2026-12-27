// The app was once at the site's own address, and its links (#/note/..., #/folder/..., ?sample=...) are in bookmarks and
// messages. They open the same place in the app, which is at /app/ now. The notes are there too: a browser keeps them
// for the site, not for one page of it. This comes first in the page, so nothing of the main page is seen on the way.
{
  const send = () => {
    if (/^#\//u.test(location.hash) || /[?&](?:sample|record)=/u.test(location.search)) location.replace(`/app/${location.search}${location.hash}`)
  }
  send()
  addEventListener('hashchange', send)
}
