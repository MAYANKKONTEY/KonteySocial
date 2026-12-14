<div align="center">

<img src="docs/logo.svg" width="112" height="112" alt="KonteySocial cat logo">

<h1>KonteySocial</h1>

<p><b>Post, schedule and grow on Instagram from your computer.</b><br>
A free Chrome extension with no account, no server and no paid plan.</p>

<p>
<img src="https://img.shields.io/badge/version-1.7.0-ff7b00" alt="Version 1.7.0">
<img src="https://img.shields.io/badge/Chrome-126%2B-ffa200?logo=googlechrome&logoColor=white" alt="Chrome 126 or newer">
<img src="https://img.shields.io/badge/Manifest-V3-8b5e34" alt="Manifest V3">
<img src="https://img.shields.io/badge/JavaScript-no%20libraries-583101?logo=javascript&logoColor=white" alt="JavaScript, no libraries">
<a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-3d2200" alt="MIT license"></a>
</p>

<p>
<a href="https://github.com/MAYANKKONTEY/KonteySocial/raw/main/konteysocial.zip"><b>⬇ Download</b></a> ·
<a href="#quick-start">Quick start</a> ·
<a href="#features">Features</a> ·
<a href="#how-it-works">How it works</a> ·
<a href="#limitations-and-risks">Risks</a>
</p>

<img src="store/images/screenshot-1-dashboard.png" width="100%" alt="KonteySocial dashboard with example data: followers, usual reel views, predictions in range and a follower chart">

<sub>The dashboard, shown with example data.</sub>

</div>

> [!IMPORTANT]
> **Early release.** Features were tested against simulated Instagram responses, not a live account. It uses Instagram's internal web endpoints, and automated use is against Instagram's Terms of Use. Read [Limitations and risks](#limitations-and-risks) first.
> Not affiliated with or endorsed by Instagram or Meta.

## Why

Posting, planning and checking results often means jumping between your phone, your computer and other tools. KonteySocial puts those jobs in one panel on instagram.com, with an estimate before you share.

## Features

- **Create:** photos, videos, carousels, reels and stories, with crop, colour, trim, cover, tags and mentions.
- **Music on any post:** type a song name and KonteySocial finds it (through Instagram's music search, or through reels that use the song when the website blocks that search), take it from any reel or song page link, or use your own audio file.
- **Planner:** drafts, scheduling, a calendar and your own posting time slots.
- **View predictor:** an estimate before you post, checked against the real number 48 hours later.
- **Viral Radar and Reel Analyzer:** find outlier reels in your niche and see why they work.
- **Insights:** engagement rate and the best day and time to post.
- **Reshare and download:** put a post, reel or story (one that mentions you) on your story with credit, or save media for personal use.
- **Tools:** follower check with CSV export, text templates and a cleaner feed. It never follows or unfollows for you.

## Quick start

1. **Download** [`konteysocial.zip`](https://github.com/MAYANKKONTEY/KonteySocial/raw/main/konteysocial.zip) and unzip it.
2. **Open** `chrome://extensions` in Chrome.
3. **Turn on** Developer mode (top right).
4. **Click Load unpacked** and choose the `konteysocial` folder.
5. **Log in** to Instagram, which opens by itself with a short welcome.

Open the panel from the 🐱 toolbar icon or the orange **+** on Instagram. Edge and Brave work the same way.

<details>
<summary><b>Updating and getting help</b></summary>
<br>

- **Update:** download the new zip, replace the old folder's files, click ↻ on the KonteySocial card in `chrome://extensions`, then reload Instagram. Your drafts and settings stay.
- **Problem:** open **Tools → 🩺 Check what works** and paste the report into a [GitHub issue](https://github.com/MAYANKKONTEY/KonteySocial/issues).

</details>

## Usage

While you write a post, the footer shows an estimate like this:

```text
📈 Expected: about 3K views (likely 2.2K–4.1K · confidence good · from your last 24 posts)
```

Then **Save draft**, **🗓 Schedule** or **Share post**.

<details>
<summary><b>Create: formats, editor, mentions, hashtags and music</b></summary>
<br>

| Tab | Accepts | Published as |
|---|---|---|
| **Post** | 1 photo or video | A photo post, or a Reel shared to feed. Instagram publishes all new feed videos as Reels. |
| **Carousel** | 2–20 photos and videos | A carousel. Every item takes item 1's shape. |
| **Reel** | 1 video, or 1 photo | A Reel. A photo becomes a 3–60 s video. You choose whether it also shows in your feed. |
| **Story** | 1 photo or video (≤ 60 s) | A 9:16 story. |

#### Edit (✎ on any item)

- **Crop:**
  - Shapes: Original, 1:1, 4:5 and 1.91:1 for posts; Original, 9:16, 4:5 and 1:1 for reels. Stories are always 9:16.
  - **Fit** shows the whole picture and fills the leftover space. **Fill** crops the picture to fill the frame.
  - Zoom with the slider or the mouse wheel. Drag the preview to reposition.
  - Rotate 90° either way, or flip.
- **Adjust:** brightness, contrast and saturation.
- **Trim** (videos): set where the video starts and ends.
- **Cover** (reels and video posts): pick a frame with the slider, or upload a photo as the cover.
- **People:**
  - On photo posts, these are tags. Drag them where you want them.
  - On stories, they are @mention stickers drawn on the story. The people are notified.

Edited videos are re-rendered in real time, so a 30 s clip takes about 30 s. Keep the tab visible while it renders.

#### Mentions and tags

- **Captions:** type `@` and choose from the suggestions. Instagram allows 20 mentions and 30 hashtags per caption.
- **Reels and videos:** tag people with the **Tag people** box. Reel tags have no position.

#### Hashtags, templates, location, links

- **＃ Hashtags** (under the caption): search hashtags and see how many posts use each one (very popular, popular, medium, niche). Click one to add it. Save the caption's hashtags as a named **set** and insert the set into later posts. The counter shows how many of the 30 allowed you've used.
- **✎ Caption templates:** insert text you saved in **Tools → Text templates**.
- **Location:** search a place and attach it to a post, carousel or reel.
- **Link sticker** (stories): paste a web address and choose top, middle or bottom. The sticker opens the link when tapped.

#### Save draft · Schedule · Share now

- **Save draft** keeps the post (files, edits, caption, music, tags) in this browser. Open it later from **Planner → Drafts**.
- **🗓 Schedule** asks for a date and time (**Next free slot** picks your next free posting time). The post is prepared right away, so keep the tab visible until it says *Scheduled*.
- **Share post** publishes now.

#### Music

There is **one box** in the Music section: type a song name **or** paste a link, then click **Get song**.

1. **🎵 Type a song name** (add the artist for a better match). KonteySocial first tries Instagram's music search. For many accounts Instagram's **website blocks that search** (it answers "Page Not Found"; only the phone app can search). Then KonteySocial looks for **reels that use the song** (Instagram search results and hashtag reels) and lists the sounds those reels use, best match first, with "from a reel by @name". Press **▶** to check it's the right one, then **Use**. The block is remembered for 7 days, so later searches go straight to reels.
2. **🔗 Paste a link.** It works like the app's **Use audio** button.
   - **A reel that plays the song:** on Instagram, open the reel → share ➤ → **Copy link**.
   - **A song page** (`instagram.com/reels/audio/…`): tap the song name on any reel → share → **Copy link**.
   - If you have the reel or song page open, just click **Use the sound from this reel / page**.
3. **📁 My own audio:** choose an MP3, M4A or WAV file from your computer (up to 30 MB).

**Library song or original sound?** A song from Instagram's music library is mixed in **and** tagged (the song name shows on your post). An **original sound** (audio someone recorded or uploaded, shown as "Original audio" or "@name · original sound") is taken from the reel and **mixed in only**: Instagram won't show a song name for it, the same as your own audio file. Instagram may mute videos with copyrighted songs it recognises.

Then choose where the song starts (slider or **Highlight** buttons), press **▶ Preview**, and set how loud the video's own sound is.

Where it works:
- **Reels, videos and stories:** the song is mixed into the video, and Instagram songs are also tagged as Instagram music.
- **Photo post:** **“Turn the photo into a video so the song plays”** is ticked by default. The photo is posted as a short video (it keeps its shape) so the song really plays. Untick it to post a plain photo with the song attached as music info only (Instagram may ignore that).
- **Carousels** (Instagram songs **and** your own audio): choose **“Mix the song into every slide”** (the default). Every slide becomes a short video with its part of the song: slide 1 plays the start, slide 2 continues, and so on, so swiping feels like one song. Set how long each photo slide plays (3–15 s). Video slides keep their length (up to 60 s) and you choose how loud their own sound is. If the song runs out, the next slide starts it again. Instagram songs are also tagged so the song name shows.
  - **“Song name only”** keeps photos as photos and only attaches an Instagram song, like the app. Instagram may ignore it on the web.
  - Rendering takes about as long as all slides together (10 photos × 6 s ≈ 1 minute). Keep the tab visible.
- **If Instagram refuses the song tag** on a reel, video or mixed carousel, the post is sent again without the tag. The song still plays because it is part of the video, and the log says so. On a plain photo or a "song name only" carousel there would be no song, so it stops and tells you instead.
- Reels with an **original sound** (no song name) can't be used. Pick a reel that shows a song name.

</details>

<details>
<summary><b>Grow: predictor, Radar, Analyzer and dashboard</b></summary>
<br>

Open **Grow** in the panel. It has four parts.

#### Predict — views before you post

While you write a post in **Create**, the footer shows an estimate, for example:

> 📈 Expected: about 3K views (likely 2.2K–4.1K · confidence good · from your last 24 posts)

How it works:
1. **Sync** reads your recent posts (views for reels and videos, likes for photos and carousels). Grow syncs on its own every 6 hours while Instagram is open.
2. The model needs **5 posts of one kind** before it guesses (with a wide range and *low* confidence at first). It looks at your recent level, posting hour, weekday and video length. From **7 posts** it is tested on your own past posts before it is used: each past post is guessed using only the posts before it, and the best settings are kept.
3. When you **Share** or **Schedule**, the guess is saved. **48 hours** after the post goes live, the real number is read and the guess is marked **In range** or **Missed**.
4. **When it fails, it improves:** each miss shifts the next guesses toward reality. If 2 of the last 5 checks miss, or the typical miss gets 1.5× worse than in testing, it retests every setting on your posts and keeps the best. Every change is listed under **How the model improved**, with the reason.

Honest limits: the range is an 80% range, so about 1 in 5 posts should land outside it even when the model is right. A post that goes viral will be missed: no tool can see Instagram's choices ahead of time. Stories are not predicted.

#### Radar — viral outliers

Add accounts in your niche (**+ Add this profile** on their page, up to 30) and click **Scan**. Each reel gets a score: **its views ÷ that account's usual views** (the median; pinned reels are left out). 5× means five times its usual. Filter by 7, 30 or 90 days. Accounts are read slowly (2 s apart), and private accounts are skipped.

#### Analyze — why a reel works

Paste a reel link (or click **Analyze** in Radar). It measures:
- the cuts and the average shot length, and when the first visual change happens (the hook),
- when sound starts and how much is silent,
- the caption's first line, length, hashtags and question,
- a **storytelling score** out of 100 (hook, sound, loop, rhythm, length, payoff, proof) and a **remake plan**.

Use it to learn the idea, not to copy the reel. Make your own version with your own footage.

#### Data and the dashboard

- **Open dashboard** opens a full page inside the extension: followers over time, predictions vs real results, how the model improved, Radar outliers, analyses and your recent posts. It updates live while Instagram syncs.
- **Export data file** saves a JSON file (`igdu-feed`, version 1). It holds your username, follower counts, the public numbers and first caption line of your recent posts, the predictions, and Radar results. **No password, cookie or message.**
- **Online dashboard** (optional): [open it](https://claude.ai/artifact/1a7TkPRLGTQgieJt2is9tM) and upload that file to see the same dashboard on any device. Signed-in viewers' files are kept in their own private space on that page; nobody else who opens it can see them, and **Remove from my account** deletes them. Without signing in, the file is only shown in that tab. The page code is in `web/` and is built with `node tools/build-online.js`.
- **Delete Grow data** clears everything Grow stored in this browser.

</details>

<details>
<summary><b>Reshare to your story</b></summary>
<br>

This works like the app's send button → **Add to story**.

1. Open a post or reel and click Instagram's **share (paper-plane)** button. Then click **＋ Add to your story** in that dialog.
2. If the button doesn't appear, open **Reshare** in the panel and paste the link.
3. Choose a background: blurred, dark or colourful. Then click **Add to your story**.

The story shows the post as a card that names the creator. It is sent as a reshare sticker that links back to the original. If the creator has turned off resharing, the button is disabled.

**Share a story to your story:**
1. Paste a story link (`instagram.com/stories/name/123…/`) in **Reshare**, or open the story and then open **Reshare** (the link is filled in), and click **Load**.
2. Instagram's rule: you can reshare a story that **mentions you**, or your own story. KonteySocial checks this and blocks other stories.
3. Click **Open in Create → Story**. The photo or video opens in Create → Story with the creator **@mentioned** as credit. Add music, text or a link if you like, then press **Share**.

</details>

<details>
<summary><b>Download</b></summary>
<br>

1. Open **Download**.
2. Set **What** (posts and reels, posts only, or reels only) and **How many** (up to 1000).
3. Type `@username`, or paste a post or reel link, and click **Find**. If you're on a profile or post page, the box is filled in for you.
4. The panel shows a grid of what it found. Click tiles to deselect any you don't want.
5. Click **Download N files**.

Files are saved to `Downloads/Instagram/<username>/<date>_<code>.jpg|mp4`. Carousels save every slide.

- Pages are loaded slowly, one every ~1.2 s, so Instagram is less likely to flag your account. Large downloads take a while, and you can stop them partway.
- Private accounts only work if you follow them.
- **Downloaded content belongs to its creators.** Keep it for personal use, and don't repost it as your own without permission. Reposting can get your account copyright strikes.

</details>

<details>
<summary><b>Planner and scheduling</b></summary>
<br>

- **Calendar:** blue dots are scheduled posts, green are posted, red are failed or missed. Click a day to see its posts.
- **Scheduled:** **Post now**, **Reschedule**, **Edit** (turns it back into a draft), or **Delete**.
- **Drafts** and **History** (posts made with this extension, with a link to each).
- **Posting time slots:** your usual posting times, used by **Next free slot**.

How scheduling works: when the time comes, the extension opens Instagram in a background tab (if none is open) and posts. **Chrome must be running and you must be logged in.** If Chrome was closed at that time, the post goes out when Chrome starts again. If it's more than 12 hours late it is marked **missed** instead, so you can decide. You get a desktop notification either way.

</details>

<details>
<summary><b>Insights</b></summary>
<br>

Type `@username` (or leave it empty for your own account), pick 12, 30 or 60 posts, and click **Analyse**. You'll see followers, engagement rate (average likes + comments ÷ followers), average likes, comments and reel views, posts per week, the best weekday and time of day (in your time zone), results by post type, and the top posts.

It only uses numbers Instagram shows on posts. Posts that hide their like count are left out. With few posts, the "best time" bars are only a rough hint.

</details>

<details>
<summary><b>Tools</b></summary>
<br>

- **🩺 Check what works:** tests each part on your real account without posting, following or deleting anything: login, profiles, your posts and reels, one post's details, downloading a file, the followers list, highlights, people/hashtag/place search, video recording, music search, finding a song by name through reels, getting a song from a reel (paste a reel link that shows a song name), downloading and decoding the song, and **a carousel with music**: it renders 2 photo slides with the song, checks the sound is in them, and uploads them to Instagram like a carousel would, without publishing (unpublished uploads aren't shown anywhere). Click **📋 Copy report** and send it when asking for help: it also lists the last 20 problems the panel showed you (time, where, short message — no cookies or tokens). These handled problems are not printed as warnings, so Chrome's **Errors** button on the extension card only shows real crashes. The panel header shows which version is running (for example **v1.7.0**). When a post fails, Create also shows a red **Details** line with Instagram's exact answer and a **📋 Copy error report** button (version, tab, music mode, every step and Instagram's answer).

- **👥 Followers check** (your account only): lists who doesn't follow you back and fans you don't follow back. Run it again later to see who **unfollowed** you and who's **new**. **Export CSV** saves the full list. It reads slowly (one page every 1.5 s) and **never unfollows anyone for you**: mass unfollowing is the fastest way to get an account limited. Accounts over 10,000 followers are only partly scanned.
- **💬 Text templates:** save replies and captions. Click into an Instagram chat box, then **Insert in chat**.
- **🧹 Clean feed:** hide sponsored posts and "Suggested for you" posts on the home feed.

</details>

## Online dashboard

Export your data file from the extension and upload it to the [online dashboard](https://claude.ai/artifact/1a7TkPRLGTQgieJt2is9tM) to view it on any device. This step is optional. Details are under **Grow** above.

<table>
<tr>
<td width="50%"><img src="store/images/screenshot-3-start.png" width="100%" alt="Online dashboard start screen with three steps: export, upload, come back"></td>
<td width="50%"><img src="store/images/screenshot-2-example.png" width="100%" alt="Predicted ranges compared with real results, and the predictor's change log"></td>
</tr>
<tr>
<td align="center"><sub>Upload your exported file</sub></td>
<td align="center"><sub>Predictions vs real results (example data)</sub></td>
</tr>
</table>

## How it works

```mermaid
flowchart LR
    BG["Service worker<br>alarms · downloads · CDN fetches"]
    subgraph page["instagram.com tab"]
        UI["Panel<br>Create · Planner · Grow · Tools"]
        MEDIA["Media engine<br>canvas + MediaRecorder"]
        API["Instagram web client"]
        DB[("IndexedDB<br>drafts · scheduled")]
    end
    UI --> MEDIA --> API --> IG[("Instagram")]
    UI <--> DB
    UI <--> BG
    UI --> FEED[("chrome.storage<br>Grow data")]
    FEED --> DASH["Extension dashboard"]
    DASH -. "you export a file" .-> WEB["Online dashboard"]
```

- **Content scripts** run the panel inside instagram.com and use your logged-in session.
- **The service worker** handles what a page can't: alarms, notifications, downloads and media fetches.
- **Scheduled posts** are rendered when you schedule them. Chrome must be running and logged in when they are due.

## Project structure

```text
manifest.json          MV3 manifest
src/
  ui.js                Panel shell, Create, Reshare, Download
  ig-api.js            Instagram web client
  media.js             Crop and adjust engine, MP4 renderer
  editor.js            Edit window
  planner.js           Calendar and scheduled-post runner
  growth-core.js       View predictor and scores (pure functions)
  grow.js, feed.js     Grow tab, sync and prediction log
  insights.js, tools.js
  background.js        Service worker
  dashboard*.js        Dashboard page and shared renderer
web/, tools/           Online dashboard and its build script
store/                 Chrome Web Store listing, privacy policy, images
docs/                  Logo and teardown notes
```

## Build and release

No dependencies and no build step for the extension.

```bash
git clone https://github.com/MAYANKKONTEY/KonteySocial.git
# then use Load unpacked on the cloned folder
```

```bash
# rebuild the release zip (manifest.json stays at the top)
zip -r konteysocial.zip manifest.json icons fonts src dashboard.html dashboard.css LICENSE
```

```bash
# rebuild web/dashboard.html (needs Node.js)
node tools/build-online.js
```

Chrome Web Store material is in [`store/`](store/).

## Privacy

The extension has no server, analytics or third-party code. Uploads and downloads go directly between your browser and Instagram, and your data stays in your browser. The online dashboard only receives a file if you upload it there yourself. Full policy: [`store/PRIVACY.md`](store/PRIVACY.md).

## Limitations and risks

- **Unofficial.** The extension uses instagram.com's internal endpoints, not Meta's public API. Instagram can change these at any time, and automated use is against its Terms of Use. Use it at a normal pace. If Instagram shows a warning or limits your account, stop and wait.
- **Untested on a real account.** Every feature was tested against simulated Instagram responses in Chrome, but not against live Instagram. In v1.3.2 the fields for music, story mentions, link stickers and reshare stickers were checked against instagrapi, an open-source client that works with the real app API. The web site may still expect something different, so if a feature fails, run **Tools → 🩺 Check what works** and keep the red **Details** line.
- **One link per story.** Instagram allows one link sticker per story and checks the link first. If it refuses the link, the story is not posted and you see why.
- **Send-button hook.** Instagram changes its page layout often, so this button may stop appearing. The **Reshare** tab always works with a pasted link.
- **Codecs.** On Windows and macOS, renders are H.264/AAC MP4. Linux Chrome has no AAC encoder, so renders there use Opus audio, which Instagram may reject.
- **Drafts and scheduled posts live in this browser only.** Clearing Instagram's site data or browsing data deletes them, and they don't sync to other computers. A scheduled post stores the prepared media, so it uses disk space until it's posted.
- **After an update, reload open Instagram tabs.** When KonteySocial is updated or reloaded, Chrome cuts off the copy already running in open tabs (Chrome calls it "Extension context invalidated"). The panel then shows an orange **↻ Reload tab** bar and the orange button gets a red dot. Reload the tab and carry on.
- **Saved music links can expire.** A draft or scheduled post with a song made days earlier may fail to load the song. Pick the song again if that happens.
- **Not supported:** filters/presets beyond the three sliders, text or GIF stickers, polls, collaborators, HEIC photos, and stories longer than 60 s (trim them first).

### Left out on purpose

- **Ghost mode** (watching stories or reading DMs without people knowing): it hides your activity from other people, so it isn't included.
- **Growth autopilot / auto-follow / auto-like / mass unfollow:** this is the kind of automation that gets accounts banned.
- **Downloading current stories:** highlights can be downloaded. Current stories can't, because opening them through the API would be a covert view.
- **AI agents that comment, like or DM for you.**
- **Copied content:** the Analyzer explains *why* a reel works. It does not download and repost it.

## Contributing

Bug reports are welcome in [issues](https://github.com/MAYANKKONTEY/KonteySocial/issues). Include the **Check what works** report.

## License

MIT, see [LICENSE](LICENSE). The heading font, Amatic SC, is under the [SIL Open Font License](fonts/OFL-AmaticSC.txt). Feature ideas were inspired by public descriptions of other creator tools; no code, names, logos or designs were copied.

<div align="center">
<sub>Built by <a href="https://github.com/MAYANKKONTEY">Mayank Kontey</a> · <a href="https://www.linkedin.com/in/mayank-kontey-312770370/">LinkedIn</a></sub>
</div>
