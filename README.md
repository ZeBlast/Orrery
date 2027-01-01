# Orrery

One list for anime, manga, TV shows and movies, with AniList-style statuses, scores and custom lists.

1. **Import AniList**: enter your username. Scores (in your own format), statuses, progress, dates, notes, custom lists and favourites come across. A private list needs an access token; the import window explains how to get one.
2. **Settings**: for movie and TV search, paste a free [TMDB](https://www.themoviedb.org/settings/api) API key.
3. **Add title**: search movies, TV (whole series or single seasons), anime or manga.

**On a phone:**
- Swipe left or right anywhere on the main screen to move to the next or previous list. The next list slides in beside the open one as you swipe; a short swipe (about a thumb’s width) switches when you let go, and a smaller one springs back.
- Press and hold a title for its quick menu: every status, Edit details and Remove.
- **Settings → Swiping** can make a swipe that starts on a title act on it instead. Pick what right and left do: next status (Planning to Watching to Completed, Paused or Dropped back to Watching), rate it, favourite, pause, drop, +1, or the quick menu. Undo follows each change.
- Swipes starting at the very edge of the screen are left to Android's back gesture.

The lists are Watching (Reading for manga), Completed, Planning, Rewatching, Paused and Dropped, in that order, and they always show, even when empty, so the row never shifts as you swipe. All, Up next, Favourites and your custom lists are hidden until you turn them on in **Settings → More lists on the main screen**; a list you create shows straight away. New lists are made in **Settings → Custom lists**. Genres, year and country are behind the filter button beside the search; it shows how many are on.

On a computer, Orrery opens on **Home**: your friends' AniList updates on the left, and on the right what you're watching (titles with new episodes first, counting only shows still airing, then the ones you changed last; the first five show, with **Show all** for the rest), then the next episodes of titles in Planning, soonest first. Every title has a heart to tap for favourites, and shows its next episode's date when one is known. Three views: a grid, a small grid (three across on a phone) and a list. Settings apply as soon as you change them. Add a title remembers your last few searches. Tap anywhere on a title to open its editor, which fits on a phone screen without scrolling: the title's details beside its poster, the description (More opens the rest), a status slider from Dropped to Rewatching (or a dropdown, in Settings), − and + for the score, count and rewatches on one line, genres among the details, and a heart beside ✕ that makes it a favourite. The title's AniList banner or TMDB backdrop shows faded across the top. Your own lists can be hidden from the editor in Settings. The editor fills in what follows as you go: choosing Completed sets the count to the end and today's finish date, a first episode or Watching starts it today, and reaching the last episode marks it Completed. Each field it fills glows for a moment. Tap × beside a date to clear it, for a title watched long ago with no date to give; a cleared date stays empty when you save and is cleared on AniList too. After a quick status change, **No date** in the message removes the dates it just filled. Adding a title from search opens it first, so you can set its status, score and progress before **Add to my list**.

After the first import, Orrery syncs with AniList by itself when you open or return to it, at most every five minutes (turn this off in Settings). The **Sync** button, or **Settings → Sync now**, syncs straight away. Without a sign-in, syncing sees only your public list.

**Sign in with AniList** (optional) brings in private entries and sends changes you make here to anime and manga back to AniList: status, score, progress, dates, notes, custom lists, favourites and removals (a removal waits ten seconds, so Undo can stop it). Turn the sending off in Settings. To set it up once:

1. On anilist.co, open Settings → Developer → Create new client.
2. Set its redirect URL to the address you open Orrery at, exactly (Settings in Orrery shows it).
3. In Orrery, open Settings → AniList, paste the client's ID number and press **Sign in**.

The sign-in lasts a year and stays in this browser; it is left out of backups.

**Sign in with Trakt** (optional) syncs your TV shows and movies with [Trakt](https://trakt.tv) both ways, on the same five-minute check and the Sync button. Watched episodes and movies go into your Trakt history, scores become Trakt ratings (1 to 10), Planning is your Trakt watchlist and Dropped is Trakt's drop. Changes made on Trakt come back here the same way, and shows and movies on Trakt that are not in Orrery yet are added (anime is left out, since it comes from AniList). A show with more than one season comes in as one title per season, the way you add seasons here; Settings → Trakt can bring shows in as one title instead. Trakt has no Rewatching, so that stays in Orrery; while you rewatch, each episode goes to Trakt as one more play. Trakt has no Paused either, and its drop covers only whole shows, so **Settings → Trakt** can sync Paused and Dropped with your other devices through a private list on your Trakt account for each (“Orrery: Paused” and “Orrery: Dropped”); each uses one of your Trakt lists. While one is off, its titles stay on this device, and Orrery says so on the list, in the editor and in Settings. Each part (watch history, ratings, watchlist, dropped shows) is sent on its own, so if Trakt turns one down, for example a watchlist at a free account's limit of 250 titles, the rest still go and only that part is tried again on the next sync; **Settings → Trakt** says when that happens. Removing a title here takes it off your Trakt watchlist and ratings. For a title you watched, Orrery asks whether to clear its Trakt watch history too (Trakt cannot bring that back) or keep it. **Settings → Trakt** can also send the movies and shows Trakt does not have yet, dated the day you finished them. To set it up once:

1. On trakt.tv, open Settings → Your API Apps → New Application.
2. Set its Redirect URI to the address you open Orrery at, exactly, and its JavaScript (CORS) origins to that address's start (for example `https://you.github.io`). Settings in Orrery shows both.
3. In Orrery, open Settings → Trakt, paste the app's Client ID and press **Sign in**.

Orrery signs in with PKCE, so it never needs the app's Client Secret: leave that on Trakt. The sign-in stays in this browser, renews itself each week, and is left out of backups.

**Friends** (with AniList sign-in) shows what the people you follow on AniList watched, read and posted, newest first, like AniList's home page. It only reads: nothing is liked, replied to or posted. Tap a title to add it or open it. Turn the list off in Settings.

**Removed on AniList:** when a signed-in sync finds that a title on your AniList list is gone (removed on the AniList site or in another app), Orrery checks once more, then asks: remove it here too, or keep it in Orrery only. It never adds such a title back to AniList.

**Where to watch:** the editor lists where a title streams. For movies and TV this comes from JustWatch through TMDB, for the country in **Settings → Where to watch** (automatic by default), with rent or buy shown when it streams nowhere. For anime it lists the streaming sites AniList links to.

**More like this:** under the editor, titles recommended alongside the one you are looking at (by AniList's users, or by TMDB). Tap one to open it, or to add it.

**Browse anime by season:** in **Add title**, pick last, this or next season to see its anime, most popular first. **Plan** adds one to Planning in a tap; tap a title to set more first. Seasons follow AniList: winter starts in December.

**New-episode alerts** (Settings → New-episode alerts): Orrery shows a notification when a new episode is out for an anime or TV show in Watching or Rewatching. It works in Chrome with Orrery installed (on Android, add it to your home screen from Chrome's menu and turn alerts on after opening it from that icon). Chrome decides when to look, at most about twice a day and more often for an app you use a lot, so an alert can come some hours after the episode is out. Anime air times come from AniList; TV needs your TMDB key. Only episodes out after you turn alerts on count, and each one is told once. Safari and Firefox cannot check in the background.

**Up next** lists what you are following with episodes out that you have not seen, then what airs soonest. Air dates come from AniList for anime and from TMDB for TV. A whole series counts in seasons and episodes (S2 E5), and the editor can jump to a season and episode.

**Stats** show time spent on each kind, how your scores spread, what you finished each year and your statuses. Each list keeps its own sort: Watching and Rewatching start on last updated, Completed on finish date, the rest on title. The ↓ button beside the sort reverses the order (A to Z becomes Z to A, newest first becomes oldest first). On a phone, the search and lists come back as soon as you scroll up, and tapping the list you're on goes back to its top. The bottom bar has + to add a title, the types (All, Anime, Manga, TV, Movies) and a More button for Sync, Stats and Settings; More turns while a sync runs and shows how many changes are waiting to send. Android's back gesture closes an open window (from a title opened in search results it goes back to the results), then returns to the list Orrery opened on and clears the filter, before it leaves Orrery. Pressing and holding a title gives +1, every status and a score. On a computer, press `/` to filter your list and `N` to add a title. The app opens from its saved copy straight away, offline too, once it has been visited; when a new version is out it is saved in the background and Orrery offers to reload.

On a phone, add it to your home screen to open it like an app. On Android, pressing and holding its icon offers Add a title, Watching and Search my list, and tapping a new-episode alert opens that show. On iPhone and iPad that app keeps its own library, so add it before importing; there **Back up to a file** opens the share menu, where Save to Files keeps the copy. Orrery needs iOS 17.5 or newer on an iPhone or iPad.

Your library is saved in this browser only. Use **Settings → Back up to a file** to keep a copy or move to another device. Importing again takes AniList's changes, but keeps anything you edited or removed here more recently. Without a sign-in nothing is written back to AniList; with one, your anime and manga changes go back as described above (unless you turn that off). The same goes for Trakt and your TV and movies.

Movie and TV details are refreshed from TMDB every five months, because TMDB allows them to be cached for six at most. Backups hold only TMDB numbers and what you entered.

It is a static page with no build step. To run it locally, serve this folder (`python3 -m http.server`) and open `http://localhost:8000/`. To put it online, turn on GitHub Pages for this repository (Settings → Pages → deploy from the main branch). Tests: `npm test` (Node 20 or newer). GitHub runs them on every push and pull request. Titles sort the way they read, so Season 2 comes before Season 10.

This application uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB. The logo in `tmdb.svg` belongs to TMDB. Orrery is not affiliated with AniList. Use of TMDB is limited to non-commercial purposes under its [API terms](https://www.themoviedb.org/api-terms-of-use).

The Manrope and Cormorant fonts in `fonts/` are used under the SIL Open Font License; their licences are in that folder.
