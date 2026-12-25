#!/usr/bin/env python3
"""Writes the website pages into web/: what-you-get, trips, pricing, your-data, about.
The words live here, the look in web/site.css, the behaviour in web/site.js and web/film.js. Run: python3 site/build.py
The home page is web/index.html with web/landing.js (source: tests/landing_build)."""
import re, pathlib, html
W = pathlib.Path(__file__).resolve().parent.parent / "web"; SITE = "https://phoenix-wealth-beryl.vercel.app"
MARK = re.search(r'<a class="pxbrand".*?<path[^>]* d="([^"]+)"', (W / "index.html").read_text(), re.S) or re.search(r'pxbrand.*?<path[^>]* d="([^"]+)"', (W / "index.html").read_text(), re.S)
LOGO = f'<svg viewBox="0 0 89 69" aria-hidden="true"><path fill-rule="evenodd" d="{MARK.group(1)}"/></svg>'
PAGES = [("what-you-get", "What you get"), ("trips", "Trips"), ("pricing", "Pricing"), ("your-data", "Your data"), ("about", "About")]
BETA = lambda c="b": f'<a class="{c}" href="/#ask" data-join>Join the beta</a>'
SIGN = lambda c="b": f'<a class="{c}" href="/#signin" data-sign>Sign in</a>'
FL = dict(re.findall(r"^  (en|it|pt): `(<svg.*?</svg>)`", (W / "app.js").read_text(), re.M)); assert len(FL) == 3   # the flags of the app
LG = [("en", "", "en", "English"), ("it", "/it", "it", "Italiano"), ("pt", "/pt", "pt-BR", "Português (Brasil)")]
FLAG = lambda slug: f"""<details class="fl"><summary aria-label="Language">{"".join(FL[k] for k, *_ in LG)}</summary><div>{"".join(f'<a href="{p}/{slug}" lang="{h}" hreflang="{h}">{FL[k]}<span>{n}</span></a>' for k, p, h, n in LG)}</div></details>"""
TRY = lambda c="l": f'<a class="{c}" href="/?demo#overview">Try it with sample data</a>'
def pic(n, alt, phone=True, eager=False): return f'<picture>{f"""<source media="(max-width:760px)" srcset="landing/{n}-p.webp">""" if phone else ""}<img src="landing/{n}.webp" alt="{alt}" {"fetchpriority=high" if eager else "loading=lazy"} decoding="async"></picture>'
def img(n, w, h, alt, lazy=True): return f'<img src="landing/{n}.webp" width="{w}" height="{h}" alt="{alt}"{" loading=lazy" if lazy else ""} decoding="async">'
def film(k): return f'<div data-film="{k}"></div>'
def dl(rows): return "<dl>" + "".join(f"<div><dt>{a}</dt><dd>{b}</dd></div>" for a, b in rows) + "</dl>"
def end(h, p): return f'<section class="end"><div class="in"><h2>{h}</h2><p class="t">{p}</p><div class="go"><a class="b" href="/?demo#overview">Try it with sample data</a>{BETA("l")}</div></div></section>'
def page(slug, title, desc, main, tone="", top="#FFFFFF", body="", og="hike"):
    links = "".join(f'<a href="/{s}"{" aria-current=page" if s == slug else ""}>{t}</a>' for s, t in PAGES)
    return f'''<!doctype html>
<html lang="en" style="--top:{top}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>{title} | Phoenix</title>
<meta name="description" content="{desc}">
<meta name="theme-color" content="{top}">
<link rel="alternate" hreflang="en" href="{SITE}/{slug}"><link rel="alternate" hreflang="it" href="{SITE}/it/{slug}"><link rel="alternate" hreflang="pt-BR" href="{SITE}/pt/{slug}">
<meta property="og:title" content="{title} | Phoenix"><meta property="og:description" content="{desc}"><meta property="og:type" content="website"><meta property="og:url" content="{SITE}/{slug}"><meta property="og:image" content="{SITE}/landing/{og}.webp"><meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/svg+xml" href="favicon.svg"><link rel="icon" type="image/png" sizes="32x32" href="favicon-32.png"><link rel="apple-touch-icon" sizes="180x180" href="apple-touch-icon.png">
<link rel="stylesheet" href="site.css">
<script>if (!matchMedia("(prefers-reduced-motion: reduce)").matches) document.documentElement.classList.add("play")</script>
</head>
<body{f' class="{body}"' if body else ""}>
<a class="skip" href="#main">Skip to the content</a>
<header class="nav{" lt" if tone else ""}"><div class="in"><a class="logo" href="/" aria-label="Phoenix, home">{LOGO}<span>Phoenix</span><em>Beta</em></a><nav aria-label="Pages">{links}</nav>{SIGN()}{FLAG(slug)}<button class="mn" type="button" aria-label="Menu" aria-expanded="false" aria-controls="menu"><i></i><i></i></button></div></header>
<div class="menu" id="menu" hidden><a href="/">Home</a>{links}{SIGN()}</div>
<main id="main">
{main}
</main>
<footer><div class="in"><div class="g"><div><a class="logo" href="/">{LOGO}<span>Phoenix</span></a><p>Made in Milan. In beta.</p></div>
<div><b>Pages</b><ul>{"".join(f'<li><a href="/{s}">{t}</a></li>' for s, t in PAGES)}</ul></div>
<div><b>Start</b><ul><li><a href="/#ask">Join the beta</a></li><li><a href="/#signin">Sign in</a></li><li><a href="/?demo#overview">Try it with sample data</a></li><li><a href="/#questions">Questions</a></li><li><a href="/#write">Send a message</a></li></ul></div>
<div><b>Small print</b><ul><li><a href="/#privacy">Privacy notice</a></li><li><a href="/#terms">Terms of use</a></li></ul></div>
<div><b>Language</b><ul class="lg"><li><a href="/{slug}" lang="en" hreflang="en">English</a></li><li><a href="/it/{slug}" lang="it" hreflang="it">Italiano</a></li><li><a href="/pt/{slug}" lang="pt-BR" hreflang="pt-BR">Português (Brasil)</a></li></ul></div></div>
<details><summary>Photographs</summary><p>Moon: Jake Hills, Unsplash. Desert at night: Jared Evans, Unsplash. Canyon: Ashim D’Silva, Unsplash. Colosseum, Piazza Gae Aulenti and dune walkers: Budgie Backgrounds, public domain (CC0). The app screens show sample data from an invented household.</p></details></div></footer>
<script src="film.js"></script>
<script src="site.js"></script>
</body>
</html>
'''
def ch(i, day, h, p, ex, vis): return f'''<section class="ch"><div class="in"><p class="day"><i style="--m:{i}"></i>{day}</p><div><h2>{h}</h2><p class="t">{p}</p><ul class="ex">{"".join(f"<li><b>{a}</b> {b}</li>" for a, b in ex)}</ul></div><div class="vis">{vis}</div></div></section>'''
PH = lambda s: f'<div class="ph">{s}</div>'
OUT = {}
OUT["what-you-get"] = page("what-you-get", "What you get", "One month with Phoenix: a plan for your pay, the week in a short letter, a warning before a contract renews, and an answer when you ask if you can afford something.", f'''
<section class="hero mo-h w">{pic("moon", "The moon seven times across a black sky, from full to deep red, during an eclipse", False, True)}<div class="in"><div class="tx"><h1>One month with Phoenix.</h1><p class="lead">What it does for you, from the day you’re paid to the last day of the month.</p></div></div></section>''' +
 ch(0, "Payday", "Your pay gets a plan before you spend it.", "Phoenix notices that your pay is in and suggests where it should go: bills first, then everyday spending, then goals. Change what you like and approve it. Your money stays in your bank the whole time.",
  [("Leave something out.", "Any part of the plan can sit this month out."), ("Paid at the end of the month?", "Put it toward the next one.")], img("ui-plan", 780, 1298, "The payday plan: 1,090.90 euros for bills and essentials, 316.60 for everyday spending, 66.67 for goals and 123.92 for the rest, with a button to approve it")) +
 ch(1, "Every day", "You know what today can cost.", "Add a purchase while you’re still in the shop, and it remembers the category for next time. Or bring in a file from your bank every now and then: CSV, Excel, OFX or QIF.",
  [("One receipt, several categories.", "Split it in a few taps."), ("Paid twice?", "It points out the duplicate."), ("Sent something back?", "The refund finds its purchase.")], img("ui-days", 780, 978, "A calendar of January. Days with more spending are darker, and it says 11.67 euros are safe to spend today")) +
 ch(2, "Monday", "A letter about last week. It takes 20 seconds.", "What you spent, how that compares with a usual week, and the one thing worth watching. There’s a monthly letter and a quarterly one too. You choose which ones you get.",
  [("Nothing to see on your lock screen.", "The notification never shows an amount.")], PH(img("ui-letter", 720, 1558, "The weekly letter on a phone: A heavier week. 181.28 euros on everyday things, 37.66 more than usual"))) +
 ch(3, "Any morning", "It tells you before the contract renews.", "Phoenix finds the subscriptions in your own history and says when one gets more expensive. For contracts, you hear about the last day you can still cancel.",
  [("What it all adds up to.", "Every regular charge, as one figure a year.")], img("ui-contract", 780, 146, "Home insurance, 180 euros, renews on 7 February, cancel by 24 January") + img("ui-subs", 780, 564, "Regular charges found: internet 29.90 euros, films 19.99 after a 2 euro rise, phone 12 euros")) +
 ch(4, "Sunday evening", "Can we afford it?", "Ask before you buy. If the answer is not this month, make it a goal: a little from every payday, and a date you can look forward to.",
  [("Bigger questions.", "Try a move, a child or a new salary, and see your next twelve months change."), ("If your pay stopped.", "See how many months your money would last.")], film("bike")) +
 ch(5, "The last day", "What’s left over goes somewhere too.", "Move what you didn’t spend to savings or a goal, and see how the month went. Then a new one starts with a clean page.",
  [("Goals with a date.", "You see what each one takes a month, and whether you’re on track."), ("Net worth.", "Every account in one figure, and how it moved.")], img("ui-goals", 780, 708, "Two goals: a vacation with 800 of 1,200 euros, on track, and an emergency fund that has reached 6,000 euros")) + f'''
<section class="all"><div class="in in2"><h2>And all year round</h2>''' + dl([("The next 90 days", "Rent, subscriptions, the card payment and your next pay on one line."), ("One budget, separate sign-ins", "Your partner sees the shared budget. You each keep one of your own if you like."), ("Shared costs", "Everyday costs at home, split equally, and what you owe each other."), ("Trips with friends", "Everyone adds what they paid. Phoenix works out who owes whom."), ("Your history from YNAB", "Accounts, categories, transactions and what you set aside each month come with you."), ("Hidden amounts", "One tap hides every amount when someone sits down next to you."), ("Face ID", "Lock the app on your phone, and get in with a look."), ("On your Home Screen", "Add it from the browser. It opens full screen like any other app."), ("Without a connection", "It opens with your last figures. What you add goes out when you’re back online."), ("Your data", "Download all of it, or delete all of it, whenever you like.")]) + "</div></section>" + end("Try it before you ask.", "Open the app with an invented household in it. No account, no e-mail, nothing to cancel."),
 tone="lt", top="#000000", body="night", og="moon")
ST = [("Start a trip", "Give it a name and a photo from your phone. Add who’s coming.", "trip-1", "Starting a trip called Sardinia with Luca, Marta and Paolo, with a photo of a pier at sunset"),
 ("Send the link", "Friends open it and tap their name. They don’t need an account, and there’s nothing to install.", "trip-2", "What a friend sees after opening the link: the trip’s photo and the question, which one are you?"),
 ("Add what you paid", "The villa, the ferry, the dinner. Say who it was for, and it’s divided to the cent.", "trip-3", "The trip’s expenses: dinner 96 euros, ferry 180, car hire 212 and villa 640"),
 ("Settle up", "Phoenix turns all of it into a few payments. Mark them paid, and everyone is even.", "trip-4", "Settle up: three payments and everyone is even")]
OUT["trips"] = page("trips", "Trips with friends", "Split a trip with friends using one link. Nobody needs an account, and Phoenix works out the few payments that make everyone even.", f'''
<section class="hero tr-h"><div class="in"><div class="tx"><h1>Come home as friends.</h1><p class="lead">One link for the whole trip. Everyone adds what they paid, and Phoenix works out who owes whom.</p><div class="go"><a class="b" href="#calc">Split a bill now</a></div></div>{film("rome")}</div></section>
<section class="how"><div class="in in2"><h2>From the first booking to the last euro.</h2><div class="g"><ol>{"".join(f'<li><h3>{a}</h3><p>{b}</p>{PH(img(c, 720, 1558, d))}</li>' for a, b, c, d in ST)}</ol><div class="st"><div class="ph" aria-hidden="true">{"".join(f'<img src="landing/{c}.webp" width="720" height="1558" alt="" loading="lazy" decoding="async">' for a, b, c, d in ST)}</div></div></div></div></section>
<section class="calc" id="calc"><div class="in in2"><h2>Try it on your last dinner.</h2><p class="t">Type what each person paid. It’s split evenly here. In a trip you can also split by amount or leave someone out.</p></div>
<div class="ba">{pic("rome", "The arches of the Colosseum in evening light")}<div class="in"><div class="bx"><div class="ch0" aria-hidden="true"><span>Who</span><span>Paid, in €</span></div><div id="cr"></div><button class="add" id="cr-add" type="button">Add a person</button><div class="out" id="cr-out" role="status"></div><p class="sm" style="margin-top:14px">Nothing you type here is sent or saved.</p></div></div></div></section>
<section class="see"><div class="in in2"><h2>Friends see the trip. Your budget stays yours.</h2><div class="g"><div><h3>What friends see</h3><ul><li>The trip’s name and photo</li><li>Who is in it</li><li>Its expenses, and who owes whom</li></ul></div><div><h3>What they never see</h3><ul><li>Your budget or your accounts</li><li>Your other trips</li><li>Your e-mail address</li></ul></div></div></div></section>
''' + end("Open a trip and see.", "There’s a finished trip and two running ones in the sample household. You don’t need an account to open them."), og="rome")
R = ["A budget of your own", "Budgets you share", "Separate sign-ins", "A plan for every payday", "The next 90 days", "Goals with a date", "Weekly, monthly, quarterly letters", "Trips with friends", "Friends without an account", "Import from your bank’s files", "Import from YNAB", "Download everything"]
OUT["pricing"] = page("pricing", "Pricing", "Phoenix is free while it’s in beta. No card, no trial that runs out, no adverts.", f'''
<section class="hero pr-h w">{pic("night", "Pale dunes under a deep blue sky with the first stars", True, True)}<div class="in"><div class="tx"><h1>Free.</h1><p class="lead">Phoenix is in beta, and the beta costs nothing. All of it, for everyone who’s in.</p><div class="go">{TRY("b")}</div></div>
<div class="slot"><div><div class="rc"><div class="hd">{LOGO}<b>Phoenix beta</b><span id="rc-d">Today</span></div><ul>{"".join(f"<li><span>{x}</span><span>0.00</span></li>" for x in R)}</ul><p class="to"><span>Total</span><span>€0.00</span></p><p class="ft"><span>Card</span><span>not asked for</span></p><p class="ft"><span>Adverts</span><span>none</span></p></div></div></div></div></section>
<section class="qa"><div class="in in2">''' + dl([("Will it stay free after the beta?", "We can’t promise that. If it ever costs something, you’ll hear about it first and decide for yourself. Nobody can be charged by surprise, because we don’t have your card."),
 ("What do you do with my data?", "Run your budget with it. It isn’t sold, and it isn’t used for adverts. <a href=\"/your-data\">See who can see what</a>"),
 ("What’s the catch?", "It’s a beta. It can have mistakes, and it changes often. Keep your own copy of anything important: one button downloads everything."),
 ("What do I need?", "A phone or a computer with a browser, and an e-mail address. You have to be 18 or older.")]) + "</div></section>" + end("See it with someone else’s numbers.", "They’re invented. Open the sample household and look at every screen before you type anything of your own."),
 tone="lt", top="#12427F", og="night")
C = ["You", "People you add", "Who runs it", "Everyone else"]
T = [("Your own budget", ["All of it", "Nothing", "No screen for it", "Nothing"]), ("A budget you share", ["All of it", "All of it, to view or to edit", "No screen for it", "Nothing"]), ("A trip", ["All of it", "All of it, and so does anyone with its private link", "No screen for it", "Nothing"]), ("Your name", ["Yes", "Yes", "Yes", "Nothing"]), ("Your e-mail address", ["Yes", "Only the owner of a budget you join", "Yes", "Nothing"]), ("Your password", ["You know it", "Nothing", "Nothing. It’s stored scrambled", "Nothing"])]
OUT["your-data"] = page("your-data", "Your data", "Who can see what in Phoenix, where it’s kept, and how to take it with you or delete it.", f'''
<section class="hero da-h w">{pic("canyon", "Inside a sandstone canyon, looking out through a gap at the sky", True, True)}<div class="in"><h1>Your money is your business.</h1><p class="lead">Here’s who can see what, where it’s kept, and how to leave with all of it.</p></div></section>
<section class="who"><div class="in in2"><h2>Who can see what</h2><table><thead><tr><td></td>{"".join(f'<th scope="col">{c}</th>' for c in C)}</tr></thead><tbody>{"".join(f'<tr><th scope="row">{a}</th>' + "".join(f'<td data-l="{C[i]}"{" class=y" if x != "Nothing" else ""}>{x}</td>' for i, x in enumerate(r)) + "</tr>" for a, r in T)}</tbody></table>
<p class="sm">“Who runs it” is the person who looks after Phoenix. They also see when you were last active and how much space you use. Because they look after the database, they could technically reach what’s stored in it, as with any service. The app gives them no screen for your money, and they only look if you ask them to fix something.</p></div></section>
<section class="keep"><div class="in in2"><h2>What keeps it safe</h2>''' + dl([("No bank login", "You add purchases or import a file. Phoenix never asks for the password of your bank, so it can’t lose it."), ("It can’t move money", "There’s no way to make a payment or a transfer from the app."), ("Kept in Frankfurt", "Your data is stored in Germany. Your own phone or computer keeps a copy until you sign out, so Phoenix opens without a connection."), ("Two-step sign-in", "Add a code from your phone to your password."), ("No leaked passwords", "A password that’s on the public list of leaked ones is refused."), ("Lost your phone?", "Sign out of every other device at once. The copy on the lost one goes as soon as it’s online."), ("No trackers, no cookies", "This website doesn’t follow you around, and neither does the app."), ("Quiet notifications", "They never show an amount."), ("A budget is closed by default", "The database refuses anyone you haven’t added.")]) + '''</div></section>
<section class="leave"><div class="in in2"><h2>Leave whenever you like.</h2><div><p class="t" style="margin-top:6px">Download everything in one file, then delete your account from the same page. Your data goes at once, and from backups within 30 days.</p><div class="go"><a class="l" href="/#privacy">Read the privacy notice</a><a class="l" href="/#terms">Terms of use</a></div></div></div></section>
''' + end("Have a look around.", "There’s an invented household in the app. Open it, press everything, and nothing is saved."),
 tone="lt", top="#3A1F33", og="canyon")
OUT["about"] = page("about", "About", "Phoenix is a small, independent budget app made in Milan. Why it exists, and what it leaves out on purpose.", f'''
<section class="hero ab-h">{pic("milan", "The UniCredit tower in Milan, seen through the oval opening of Piazza Gae Aulenti", True, True)}<div class="in"><div class="tx"><h1>Made in Milan, for people with a payday.</h1><p class="lead">Phoenix is a small, independent app. It answers one question: will my money last until I’m paid again?</p></div></div></section>
<section class="why"><div class="in in2"><p>It started as a replacement for a budget app we were paying for.</p><p>We wanted one budget for the household and a sign-in for each person. We wanted to see a tight week while there was still time to do something about it. And we wanted to split a trip with friends who would never install an app for it.</p><p class="q">So that’s what it does.</p></div></section>
<section class="out2"><div class="in in2"><h2>Left out on purpose</h2>''' + dl([("Your bank login", "A bank connection is convenient until someone else has it. You add purchases yourself or import a file."), ("Payments", "Phoenix can tell you what to move and why. Moving it is up to you, in your own bank."), ("Adverts", "Nobody pays to be shown to you, so no suggestion in the app is there to sell you something."), ("A chatbot", "The answers are sums on your own numbers. The same question gives the same answer every time, and you can check it.")]) + '''</div></section>
<section class="now"><div class="in in2"><h2>Where it is now</h2><div><p class="t">Phoenix is in beta. It works, and it still changes often. We let people in one at a time, and a person reads every request.</p><p class="t">Next on the list is a widget for your phone, so you see where you stand before you open anything.</p><div class="go"><a class="b" href="/#ask" data-join>Join the beta</a><a class="l" href="/#write">Send a message</a></div></div></div></section>
''' + end("Look around first.", "The app is open with an invented household in it. You don’t need an account, and nothing you change there is saved."),
 tone="lt", top="#000000", og="milan")
for k, v in OUT.items(): (W / f"{k}.html").write_text(v); print(k, len(v))
print("Now run i18n/build.py: it makes the Italian and Portuguese pages from these.")
