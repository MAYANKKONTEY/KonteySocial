# Teardown: why Inssist and vidIQ grew, and what this project takes from that

Written December 2026. **Sources:** only the two products' public web pages (inssist.com, vidiq.com), read once. Their numbers below are their own marketing claims; none were checked. There is no traffic, revenue or retention data here, so the "why" parts are reasoned guesses and are marked as such.

The method: find the 1–2 things each product can't lose without collapsing (the **driver**), name why people tell others about it (the **share trigger**), check what is luck or size (the **replicability check**), then turn it into a principle for this project. Copy the mechanism, never the product.

## Inssist

**What they say (facts from their page):** "Growth Assistant for Instagram". Free plan plus Pro (about $14.5/month) and Lifetime (about $145). Claims 500K+ creators. Scheduled posts publish from their cloud. Also offers an MCP server for AI assistants.

| Layer | Teardown |
|---|---|
| Hook | "Do on desktop what Instagram only lets you do on the phone." One sentence, instantly checkable. |
| Driver 1 | **A missing feature, not a better one.** Desktop posting of stories and reels, DMs, scheduling. People search for exactly these gaps. |
| Driver 2 | **Freemium gate at the moment of value.** You post for free, then hit a limit on scheduling or growth tools while already invested. |
| Share trigger | Practical value: "how do I post a story from my laptop?" gets answered with a link. |
| Incidental | Visual style, the exact feature list, the AI branding. Remove them and the product still works. |
| Replicability | High for the driver (the gap still exists). Low for distribution: years of store reviews and search ranking are a head start. Some paid features (growth autopilot, ghost mode) carry account-ban or ethics risk. |

**Principle:** solve a gap people already search for, and let them feel the value before any limit.

## vidIQ

**What they say (facts from their page):** Outliers are videos "massively overperforming compared to a channel's usual baseline"; "a score of 5x means five times its usual views". Uses views per hour (VPH). Free plan shows 6 outliers per search; Boost about $16.58/month. Claims 30M+ creators and a 4.8 rating. No "predicted views before posting" feature was found on the pages read.

| Layer | Teardown |
|---|---|
| Hook | "See which videos are blowing up in your niche right now." |
| Driver 1 | **A number the platform doesn't show you.** The outlier score (views ÷ the channel's usual) turns a feed of videos into a ranked list of ideas that worked *for their size*. |
| Driver 2 | **One simple unit.** "5×" needs no explanation, so people repeat it. |
| Share trigger | Social currency ("look at this 40× outlier") and practical value (ideas to make). |
| Incidental | AI coach branding, extension vs web app, colour scheme. |
| Replicability | The score is easy to compute from public numbers. Their scale (search data across millions of channels) is not replicable; a per-user watchlist is. |

**Principle:** show creators a clear number they can't get natively, relative to the account's own normal.

## What this project does with it

| Principle | Applied here | Not copied |
|---|---|---|
| Solve a known gap | Desktop posting with music, stories with mentions and links, scheduling (v1.0–1.3) | Their code, names, logos, page design |
| Value before limits | Everything is free. There is no limit to hit. | Paid tiers |
| A number the platform hides | Outlier score in **Radar**; views per hour; "rising" between scans | Their cross-platform search index |
| One simple unit | "5×", "about 3K views (2.2K–4.1K)" | — |
| **New: a promise that checks itself** | The **view predictor** saves each guess and grades it 48 h later. Misses retune the model, and the change log is public on the dashboard. Neither product, as far as their pages show, grades its own predictions in front of the user. | — |
| Data you can take with you | Export file + dashboard in the extension + optional online dashboard | Accounts, servers |

## Left out on purpose

- **Growth autopilot, auto-follow, auto-like, AI agents that comment or DM.** These risk the user's account and spam other people.
- **Ghost mode.** It hides the user's activity from the people they watch.
- **Cloud publishing.** It needs a server holding the user's session; this project keeps everything in the browser.

## Honest gaps

- Two products and their landing pages are a small sample. Their growth also comes from age, ad spend and store ranking, which this teardown can't see.
- "Prediction that grades itself" is a bet, not proof. Whether creators value it is unknown until people use it.
