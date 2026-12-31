# Live games, the wire, and the app icon

## The Live page

`/live` is one screen: every score, one game on stage, and its player stats. `lib/gamecast.js` turns ESPN's play-by-play
into one list of plays for hockey, football and baseball; `web/live/scene.js` draws it on a canvas in three dimensions;
`web/live/cast.js` runs the replay, the slider and the lists. A game is kept in the page once loaded and is fetched ahead
when the pointer or a finger lands on it, so changing game took 25 to 36 ms when measured. `/live#nhl/401893033` links to a game.

The picture depends only on which play it is and how far through it is, so the slider can jump anywhere. A live game
opens at its latest play and follows it (asked every 3 seconds; an unchanged game answers in a few bytes). A finished
game replays from the start, or only its scoring plays and the biggest swings in win chance.

What is the source's and what is drawn:

| | from the source | drawn |
|---|---|---|
| Hockey | where each shot, hit and penalty happened | the puck's path to the net |
| Football | yard line at the start and end, left, middle or right | which of three lanes, the ball's arc |
| Baseball | where the ball landed, its type, pitch speed | the height of the arc, typical fences (330 to 400 ft) |

The line under the stage is ESPN's win chance. ESPN gives none for hockey, so there it is which team has been taking
more shots lately. Player stats are totals for the whole game so far, whatever play is on stage. Tapping a player draws
only his plays; football plays name players in words, so a name two teammates share is left out.

## Live games

One stream, `/api/live/stream`, carries every game that is on, in every sport. `lib/live.js` looks at the engines once a
second and sends only the rows that changed. The line under the top bar (`web/ui/live.js`, `web/ui/live.css`) paints
them, one slim pill a game on one 40px line: the clock, both scores, a gold dot beside the team with the ball, and the
situation (down and distance, shots, outs). The last play is the pill's tooltip. The line is labelled "Live" while a
game is in progress and "Next" when the stream only holds games about to start; it shows nothing the stream did not
send. The Odds page shows the clock and score in a live game's row instead of the word LIVE.

A pill lights up only when a score really changed. The server names the change from the points ("Touchdown · ARMY +6",
"Field goal", "Goal", "2 runs") and keeps it on the row for 45 seconds. Nothing on the line runs on a timer of its own
or at random; `tests/live.test.js` holds that.

### Where the delay was

Measured on a real game (Army at Virginia Tech, 28 Dec 2026), comparing our stream with ESPN's scoreboard polled once a
second:

| | behind the source |
|---|---|
| before | 8.5 s and 9.8 s (two clock changes) |
| after | median 1.8 s, worst 4.1 s (seven clock changes) |

Two causes. The engines only refreshed quickly when someone had a classic board open, so the Odds and Edges pages could
sit 30 to 45 seconds behind. And ESPN serves the scoreboard asked for by week or date about eight seconds staler than
the same scoreboard asked for with no date; a cache-buster does not change that. Football now lays the undated
scoreboard over the week's games while a game is on (`scoreboardNow` in `lib/sports/football-sources.js`), and every
sport's engine is asked again every 3 seconds while a game is on and someone is watching. With nobody watching, nothing
is polled faster than before.

MLB is out of season, so its live row is built and tested but has not been watched against a real game.

## The wire (`/news`)

`lib/wire.js` reads ESPN's injury reports (NFL, NHL, MLB), ESPN's headlines (all four sports) and MLB's official
transactions, and diffs each reading against the last one. A status change becomes its own line that says what it was
before ("Questionable → Out"); a player coming off the report is "Active"; a new note on the same status is a "New
note". Injury blurbs usually land before the headline about the same thing, which is why they lead the page.

Every line keeps two times: when the source posted it and when this server first saw it. The page shows the gap ("here
40 s after the source posted it"). Lines that were already on the reports the first time the server looked say so and
claim no timing. A line about a team that plays in the next day and a half is tagged with that game.

How often each source is read: injuries every 30 to 45 seconds and headlines every 40 seconds while the page is open
(every 2 minutes otherwise), MLB transactions every 5 minutes. The page shows the last read of each. There is no
college injury report worth reading at the source, so college news is headlines only.

## The app icon

One mark for the whole site, in `web/ui/icons/`: a lamp over an odds board with one price lit. The home-screen icons
for each sport and the top bar use the same mark. The captured originals under `original/` are untouched;
`lib/frontend.js` serves the new files in front of them.
