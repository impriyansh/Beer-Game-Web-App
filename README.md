# Beer Game

Play the Beer Game in your browser. It's a classic classroom game about supply chains. You run one part of a
chain that makes and sells beer, and bots run the other three parts. Even when customers barely change what
they buy, orders further up the chain start swinging wildly. That's called the **bullwhip effect**, and this
game lets you see it happen.

**Play it here:** https://impriyansh.github.io/Beer-Game-Web-App/

## What is the bullwhip effect?

Picture cracking a whip. A small flick of your wrist turns into a huge snap at the far end. Supply chains do the
same thing with orders.

Say customers start buying 8 cases a week instead of 4. The retailer sees shelves emptying and orders a bit extra
to be safe. The wholesaler sees that bigger order and adds a bit extra of its own. By the time the order reaches
the factory, a small bump in what people buy has turned into a giant spike in what gets brewed. A few weeks later
all that beer arrives at once, everyone has far too much, and orders drop to nothing.

It happens for three simple reasons:

- **Delays.** Beer you order today doesn't show up for weeks, so it feels like nothing is coming.
- **Forgetting what's on the way.** People look at their empty shelves and order again, even though plenty is
  already on its way to them.
- **Only seeing your neighbour.** Each player only sees orders from the player below, not what customers really
  want, so everyone reacts to the others' panic.

Real companies see this with everything from diapers to computer chips. The fix is the same as in this game: be
patient, and count what's already on its way before you order more.

The game explains this on the page too. Click **What is the bullwhip effect?** under the title. When a game ends,
it also shows how much the swings grew in your game, using your own numbers.

## How the game works

There are four players in a line. Beer goes down the line to customers, and orders go up the line:

```
Customer ← Retailer ← Wholesaler ← Distributor ← Factory ← brewing
```

You pick one seat. Every week:

1. Beer you ordered a while ago shows up.
2. An order comes in from the player below you. If you're the retailer, it comes from customers.
3. You send out as much as you can. Anything you can't send, you still owe.
4. You decide how much to order from the player above you.

Beer sitting in stock costs money every week, and beer you owe costs twice as much. The whole team is trying to
keep the total cost low. Like the real board game, you only see your own numbers. Tick **Show the whole chain**
if you want to see everyone's.

When the game ends you'll see each player's **bullwhip number**. It tells you how much that player's orders
jumped around compared with what customers actually wanted. 1 means the same amount. Anything above 1 means the
swings got bigger by the time they reached that player.

### What you can change

| Setting | Starts at | What it means |
|---|---|---|
| Weeks | 36 | how long the game lasts |
| Customer demand | 4 cases a week, then 8 from week 5 | you can also pick steady, random or up-and-down in waves |
| Order delay | 1 week | how long an order takes to reach the player above |
| Shipping delay | 2 weeks | how long beer takes to reach the player below |
| Production delay | 2 weeks | how long the factory takes to brew |
| Starting stock | 12 cases | everyone starts with this much |
| Holding cost | 0.5 per case per week | the cost of beer sitting in stock |
| Backlog cost | 1 per case per week | the cost of beer you owe but haven't sent |

### The bots

- **Like a typical person:** guesses demand from recent weeks and tries to get its stock back to normal, but
  mostly forgets about beer it has already ordered. That's the mistake most real players make, and it's what
  causes the bullwhip.
- **Careful:** does the same thing but always counts the beer that's already on its way. Much calmer.
- **Simple:** just orders whatever it was asked for.

## Running it on your computer

There's nothing to install or build. You just need something that serves the `web/` folder, for example:

```sh
npx serve web
# or
python3 -m http.server -d web
```

Then open the address it prints. Double-clicking `index.html` won't work, because browsers don't allow this kind
of JavaScript to load straight from a file.

To run the tests you need Node 18 or newer:

```sh
npm test
```

## What's where

```
web/index.html       the page
web/style.css        how it looks, in light and dark mode
web/src/engine.js    the game itself: players, bots, demand and the bullwhip number
web/src/chart.js     the line charts
web/src/app.js       connects the game to the page
test/                tests for the game
.github/workflows/   runs the tests, puts the site online, and has Claude review pull requests
```

## Where the data comes from

There's no dataset. The app makes up customer demand in your browser from the pattern you pick. Random demand
uses a seed, so the same seed always gives the same game.

The rules and starting numbers come from the MIT Beer Distribution Game, as written up by John D. Sterman in
"Modeling Managerial Behavior: Misperceptions of Feedback in a Dynamic Decision Making Experiment",
*Management Science* 35(3), 1989. The "typical person" bot copies how real players behaved in that study.
