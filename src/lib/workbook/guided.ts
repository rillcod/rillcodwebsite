/**
 * Guided work for one lesson: see it working, do it, change it, add to it, then make it your own.
 *
 * Every example is real and small enough to type in class. The learner chooses what their own
 * version is about, and the blanks show where to write. `answers` go only in the teacher's copy.
 * The Python here is run by a check, so what the page says it shows is what it shows.
 */
import type { Idea } from '@/lib/practice/code-questions';

/** `____` is a blank to write in. */
export type Guided = {
  title: string;
  /** What the learner has at the end of the lesson. */
  end: string;
  start: string; code: string; shows: string;
  /** What to do, and what the teacher should see. */
  change: [string, string];
  add: [string, string, string];
  yours: { choices: [string, string, string]; frame: string; sample: string };
  stuck: string;
  /** Try this, and what it should do. */
  tests: Array<[string, string]>;
  /** For a second lesson on the same idea: the lines of a finished program, to put in order. */
  next?: { title: string; goal: string; lines: string[]; shows: string; mine: string };
};

const TYPE = 'Type it and run it.', BLOCKS = 'Build it and run it.', PAGE = 'Type it and open the page.';
const RED = 'Python shows an error. Put it back';

const PYTHON = {
  python: {
    title: 'Tell us about someone', end: 'A program that tells people about someone you know.', start: TYPE, code: 'name = "Ada"\nsnack = "puff-puff"\nprint(name, "likes", snack)', shows: 'Ada likes puff-puff',
    change: ['Put in your own name and snack.', 'Their own name and snack, for example: Musa likes suya'],
    add: ['Save your class too, then show it.', 'level = ____\nprint("I am in", ____)', 'level = "JSS 1"\nprint("I am in", level)'],
    yours: { choices: ['my best friend', 'my football team', 'my favourite food'], frame: '____ = "____"\n____ = "____"\nprint(____, "____", ____)', sample: 'team = "Super Eagles"\ncolour = "green"\nprint(team, "wear", colour)' },
    stuck: 'Words need quote marks. The name of a box does not.',
    tests: [['Change only the name', 'The new name shows'], ['Take out one quote mark', RED], ['Change the snack', 'Only the snack changes']],
    next: { title: 'Put the timetable in order', goal: 'It says when a lesson starts, then when it moves.', lines: ['subject = "Science"', 'time = 9', 'print(subject, "starts at", time)', 'time = 10', 'print("Now it starts at", time)'], shows: 'Science starts at 9\nNow it starts at 10', mine: 'Use your best subject and its real time.' },
  },
  operators: {
    title: 'Run a snack shop', end: 'A program that works out a shop bill and the change.', start: TYPE, code: 'price = 350\nhow_many = 3\ntotal = price * how_many\nprint("Pay", total, "naira")', shows: 'Pay 1050 naira',
    change: ['Someone buys 5. Change one number.', 'Pay 1750 naira'],
    add: ['They pay with ₦2,000. Show the change.', 'change = 2000 - ____\nprint("Change:", ____)', 'change = 2000 - total\nprint("Change:", change)'],
    yours: { choices: ['a hair salon', 'a viewing centre', 'a bus ticket'], frame: 'price = ____\nhow_many = ____\nprint("Pay", ____ * ____)', sample: 'price = 1500\nhow_many = 2\nprint("Pay", price * how_many)' },
    stuck: 'Numbers you work with have no quote marks.',
    tests: [['Buy 0', 'Pay 0 naira'], ['Buy 10', 'Pay 3500 naira'], ['Put quote marks round 350', 'It repeats 350 and does not multiply']],
    next: { title: 'Put the sharing in order', goal: 'It shares money between friends.', lines: ['money = 5000', 'friends = 4', 'each = money / friends', 'print("Each friend gets", each)'], shows: 'Each friend gets 1250.0', mine: 'Use your own amount and number of friends.' },
  },
  io: {
    title: 'Make a welcome desk', end: 'A program that welcomes any visitor by name.', start: TYPE, code: 'name = input("Your name? ")\ntown = input("Your town? ")\nprint("Welcome", name, "from", town)', shows: 'Your name? Tobi\nYour town? Benin\nWelcome Tobi from Benin',
    change: ['Make the greeting more friendly.', 'New words inside the last print'],
    add: ['Ask for an age. Show the age next year.', 'age = int(input("____"))\nprint("Next year:", ____ + 1)', 'age = int(input("Your age? "))\nprint("Next year:", age + 1)'],
    yours: { choices: ['a clinic desk', 'a party list', 'a taxi booking'], frame: '____ = input("____")\n____ = input("____")\nprint("____", ____, ____)', sample: 'name = input("Name? ")\nplace = input("Going to? ")\nprint("Taxi for", name, place)' },
    stuck: 'input gives words. Use int( ) when you need a number.',
    tests: [['Type your real name', 'It greets you'], ['Press Enter without typing', 'The name is empty'], ['Type ten for the age', 'Python shows an error. Type 10']],
    next: { title: 'Put the ticket desk in order', goal: 'It asks for a film and seats, then shows the price.', lines: ['film = input("Which film? ")', 'seats = int(input("How many seats? "))', 'cost = seats * 1000', 'print(film, "costs", cost)'], shows: 'Which film? Lion\nHow many seats? 2\nLion costs 2000', mine: 'Sell tickets for a match or a school party.' },
  },
  choose: {
    title: 'Pass or try again', end: 'A program that looks at a score and gives the right advice.', start: TYPE, code: 'score = 72\nif score >= 50:\n    print("You passed")\nelse:\n    print("Try again")', shows: 'You passed',
    change: ['Make the score 35.', 'Try again'],
    add: ['Give a star for 90 and above. It goes in place of line 2.', 'if score >= ____:\n    print("____")\nelif score >= 50:', 'if score >= 90:\n    print("Star!")\nelif score >= 50:'],
    yours: { choices: ['Can I ride this?', 'Can I buy it?', 'Is it too hot?'], frame: '____ = ____\nif ____ >= ____:\n    print("____")\nelse:\n    print("____")', sample: 'height = 130\nif height >= 120:\n    print("Get on")\nelse:\n    print("Wait a year")' },
    stuck: 'End the if line with a colon. Move the next line in.',
    tests: [['A score of 50', 'You passed'], ['A score of 49', 'Try again'], ['A score of 0', 'Try again']],
    next: { title: 'Put the data check in order', goal: 'It looks at your data and says what you can do.', lines: ['data = 120', 'if data > 500:', '    print("Watch the video")', 'elif data > 100:', '    print("Read the page")', 'else:', '    print("Save your data")'], shows: 'Read the page', mine: 'Check the money in your pocket instead.' },
  },
  loops: {
    title: 'Save money every day', end: 'A program that counts your savings for any number of days.', start: TYPE, code: 'for day in range(1, 4):\n    print("Day", day, "save 200")\nprint("Total:", 3 * 200)', shows: 'Day 1 save 200\nDay 2 save 200\nDay 3 save 200\nTotal: 600',
    change: ['Save for 7 days. Change two numbers.', 'range(1, 8) and 7 * 200. Total: 1400'],
    add: ['Let the computer add it up.', 'total = 0\nfor day in range(1, 8):\n    total = total + ____\nprint(____)', 'total = 0\nfor day in range(1, 8):\n    total = total + 200\nprint(total)'],
    yours: { choices: ['laps round the field', 'press-ups', 'pages to read'], frame: 'for ____ in range(1, ____):\n    print("____", ____)', sample: 'for lap in range(1, 6):\n    print("Lap", lap)' },
    stuck: 'range(1, 4) stops at 3. It never shows the last number.',
    tests: [['range(1, 2)', 'One day shows'], ['range(1, 11)', 'Ten days show'], ['Take away the spaces before print', RED]],
    next: { title: 'Put the countdown in order', goal: 'It counts down and then says Go!', lines: ['count = 5', 'while count > 0:', '    print(count)', '    count = count - 1', 'print("Go!")'], shows: '5\n4\n3\n2\n1\nGo!', mine: 'Start from your own number. End with your own words.' },
  },
  functions: {
    title: 'Write it once, use it many times', end: 'Your own command, ready to use again and again.', start: TYPE, code: 'def greet(name):\n    print("Hello", name)\n\ngreet("Ada")\ngreet("Musa")', shows: 'Hello Ada\nHello Musa',
    change: ['Greet three of your own friends.', 'Three greet lines, so three greetings show'],
    add: ['Make one that adds a delivery fee of 200.', 'def with_delivery(price):\n    return price + ____\nprint(with_delivery(____))', 'def with_delivery(price):\n    return price + 200\nprint(with_delivery(1500))'],
    yours: { choices: ['cheer for a player', 'a birthday wish', 'call a class to line up'], frame: 'def ____(____):\n    print("____", ____)\n____("____")', sample: 'def cheer(player):\n    print("Go go go", player)\ncheer("Osimhen")' },
    stuck: 'Nothing happens until you call it: its name, then brackets.',
    tests: [['Call it five times', 'It runs five times'], ['Take out the last line', 'It greets one person less'], ['Leave the brackets empty', RED]],
    next: { title: 'Put the area machine in order', goal: 'It works out the size of a room.', lines: ['def area(length, width):', '    return length * width', 'room = area(5, 4)', 'print("The room is", room)'], shows: 'The room is 20', mine: 'Measure your classroom or bedroom in steps.' },
  },
  lists: {
    title: 'Keep a list of friends', end: 'A program that keeps a list of names and counts them.', start: TYPE, code: 'friends = ["Ada", "Tobi"]\nfriends.append("Musa")\nprint(friends[0])\nprint(len(friends))', shows: 'Ada\n3',
    change: ['Use the names of your own friends.', 'Their first friend, then 3'],
    add: ['Show every name, one on each line.', 'for ____ in friends:\n    print(____)', 'for friend in friends:\n    print(friend)'],
    yours: { choices: ['songs I like', 'things to buy', 'players in my team'], frame: '____ = ["____", "____"]\n____.append("____")\nprint(len(____))', sample: 'songs = ["Holy", "Shine"]\nsongs.append("Rise")\nprint(len(songs))' },
    stuck: 'Counting starts at 0, so the first name is friends[0].',
    tests: [['friends[1]', 'The second name shows'], ['friends[9]', 'Python shows an error. There is no name there'], ['Add two more names', 'It counts 5']],
    next: { title: 'Put the shopping in order', goal: 'It makes a list, then takes off what we bought.', lines: ['shopping = ["rice"]', 'shopping.append("beans")', 'shopping.remove("rice")', 'print(shopping)'], shows: '[\'beans\']', mine: 'Use what your home needs this week.' },
  },
  dictionary: {
    title: 'Find it by name', end: 'A program that finds a number when you give it a name.', start: TYPE, code: 'goals = {\n    "Ada": 4,\n    "Musa": 7\n}\nprint(goals["Ada"])', shows: '4',
    change: ['Ask for Musa’s goals.', '7'],
    add: ['Add yourself, then show your goals.', 'goals["____"] = ____\nprint(goals["____"])', 'goals["Efe"] = 5\nprint(goals["Efe"])'],
    yours: { choices: ['food and prices', 'states and capitals', 'friends and birthdays'], frame: '____ = {\n    "____": "____"\n}\nprint(____["____"])', sample: 'capitals = {\n    "Edo": "Benin City"\n}\nprint(capitals["Edo"])' },
    stuck: 'Spell the name exactly. "ada" is not "Ada".',
    tests: [['goals["Musa"]', '7'], ['goals["musa"]', 'Python shows an error. Check the capital letter'], ['Give Ada a new number', 'The new number shows']],
    next: { title: 'Put the price list in order', goal: 'It adds milk, then works out the bill.', lines: ['prices = {"rice": 900, "egg": 200}', 'prices["milk"] = 600', 'bill = prices["rice"] + prices["milk"]', 'print("Pay", bill)'], shows: 'Pay 1500', mine: 'Use real prices from a shop near you.' },
  },
  files: {
    title: 'Keep a diary that stays', end: 'A diary that is still there tomorrow.', start: TYPE, code: 'with open("diary.txt", "a") as book:\n    book.write("I coded today.\\n")\nwith open("diary.txt") as book:\n    print(book.read())', shows: 'I coded today.',
    change: ['Write what you did today. Run it again.', 'The old line stays and the new one is added'],
    add: ['Ask the person what to write.', 'words = input("____")\nwith open("diary.txt", "a") as book:\n    book.write(____ + "\\n")', 'words = input("What happened? ")\nwith open("diary.txt", "a") as book:\n    book.write(words + "\\n")'],
    yours: { choices: ['a match score book', 'a savings book', 'a reading list'], frame: 'with open("____.txt", "a") as page:\n    page.write("____\\n")', sample: 'with open("scores.txt", "a") as page:\n    page.write("Lions 2, Eagles 1\\n")' },
    stuck: '"a" adds to the file. "w" wipes it clean first.',
    tests: [['Run it three times', 'Every line is still there'], ['Change "a" to "w"', 'Only the last line is left'], ['Open a name that is not there', 'Python shows an error. Check the name']],
    next: { title: 'Put the score saver in order', goal: 'It saves your best score and reads it back.', lines: ['with open("best.txt", "w") as page:', '    page.write("15")', 'with open("best.txt") as page:', '    best = int(page.read())', 'print("Best score:", best)'], shows: 'Best score: 15', mine: 'Save your own best score in a game.' },
  },
  errors: {
    title: 'Stay calm when people mistype', end: 'A program that does not crash when someone types the wrong thing.', start: TYPE, code: 'try:\n    age = int(input("Your age? "))\n    print("Next year:", age + 1)\nexcept ValueError:\n    print("Please type a number")', shows: 'Your age? ten\nPlease type a number',
    change: ['Write your own kind message.', 'Their words show when someone types a word'],
    add: ['Keep asking until it is a number.', 'age = None\nwhile age is ____:\n    # put your try and except here', 'age = None\nwhile age is None:\n    # put your try and except here'],
    yours: { choices: ['a PIN check', 'how many to buy', 'a score out of 10'], frame: 'try:\n    ____ = int(input("____"))\nexcept ValueError:\n    print("____")', sample: 'try:\n    many = int(input("How many? "))\nexcept ValueError:\n    print("Use a number, please")' },
    stuck: 'try and except both end with a colon.',
    tests: [['Type 12', 'Next year: 13'], ['Type ten', 'Your kind message shows'], ['Press Enter only', 'Your kind message shows']],
    next: { title: 'Put the safe sharing in order', goal: 'It does not crash when there is nobody to share with.', lines: ['money = 1000', 'friends = 0', 'try:', '    print(money / friends)', 'except ZeroDivisionError:', '    print("Nobody to share with")'], shows: 'Nobody to share with', mine: 'Share sweets or data instead.' },
  },
  objects: {
    title: 'Describe a phone', end: 'Phones made in code, each with its own name and price.', start: TYPE, code: 'class Phone:\n    def __init__(self, name, price):\n        self.name = name\n        self.price = price\n\nmine = Phone("Ace", 90000)\nprint(mine.name, mine.price)', shows: 'Ace 90000',
    change: ['Make a second phone for a friend and show it.', 'theirs = Phone("Star", 60000), then a second print'],
    add: ['Teach every phone to ring.', '    def ring(self):\n        print(self.____, "is ringing")\nmine.____()', '    def ring(self):\n        print(self.name, "is ringing")\nmine.ring()'],
    yours: { choices: ['a player', 'a pet', 'a school bus'], frame: 'class ____:\n    def __init__(self, name):\n        self.name = ____\nmine = ____("____")', sample: 'class Pet:\n    def __init__(self, name):\n        self.name = name\nmine = Pet("Bingo")' },
    stuck: 'Write self. before anything that belongs to the object.',
    tests: [['Show the second phone', 'Its own name and price'], ['Change one price', 'The other phone stays the same'], ['Take out self.', RED]],
    next: { title: 'Put the pet in order', goal: 'It makes a pet that can speak.', lines: ['class Pet:', '    def __init__(self, name):', '        self.name = name', '    def speak(self):', '        print(self.name, "says hello")', 'dog = Pet("Bingo")', 'dog.speak()'], shows: 'Bingo says hello', mine: 'Make your own pet, player or robot.' },
  },
  modules: {
    title: 'Roll the dice', end: 'A dice game to play with a friend.', start: TYPE, code: 'import random\nroll = random.randint(1, 6)\nprint("You rolled", roll)', shows: 'You rolled 4\n(yours can be different)',
    change: ['Make a dice with 10 sides.', 'randint(1, 10)'],
    add: ['A friend rolls too. Who wins?', 'friend = random.randint(1, ____)\nif roll > ____:\n    print("I win!")', 'friend = random.randint(1, 10)\nif roll > friend:\n    print("I win!")'],
    yours: { choices: ['pick a winner', 'choose my dinner', 'who goes first'], frame: 'import random\n____ = ["____", "____", "____"]\nprint(random.choice(____))', sample: 'import random\nfood = ["rice", "yam", "beans"]\nprint(random.choice(food))' },
    stuck: 'Write import at the top, before you use it.',
    tests: [['Run it five times', 'The number changes'], ['Use randint(1, 1)', 'It is always 1'], ['Take out import random', RED]],
    next: { title: 'Put the pizza in order', goal: 'It shares slices fairly and shows whole slices only.', lines: ['import math', 'slices = 8', 'people = 3', 'each = math.floor(slices / people)', 'print("Slices each:", each)'], shows: 'Slices each: 2', mine: 'Share something from your own home.' },
  },
} satisfies Partial<Record<Idea, Guided>>;

const WEB = {
  web: {
    title: 'A page for a real shop', end: 'A page for a real place, ready to show on a phone.', start: PAGE, code: '<h1>Mama Tee Foods</h1>\n<p>Hot rice every day.</p>\n<button>Order now</button>', shows: 'A big heading, one line of words and a button',
    change: ['Make it a page for your school.', 'The school’s name and words show'],
    add: ['Add a list of three things you offer.', '<ul>\n  <li>____</li>\n  <li>____</li>\n  <li>____</li>\n</ul>', '<ul>\n  <li>Coding</li>\n  <li>Music</li>\n  <li>Football</li>\n</ul>'],
    yours: { choices: ['my team', 'a birthday', 'a shop I know'], frame: '<h1>____</h1>\n<p>____</p>\n<button>____</button>', sample: '<h1>Eagles FC</h1>\n<p>We play on Friday.</p>\n<button>Join us</button>' },
    stuck: 'Close what you open: <p> needs </p>.',
    tests: [['Open it on a phone', 'You can read every word'], ['Take out </h1>', 'The next words go big too. Put it back'], ['Show it to a friend', 'They can say what it is for']],
    next: { title: 'Put the page in order', goal: 'It shows a full page for a school.', lines: ['<html>', '<body>', '<h1>My school</h1>', '<p>We open at 8.</p>', '</body>', '</html>'], shows: 'A big heading, then a line of words', mine: 'Use your own school and its real opening time.' },
  },
  page: {
    title: 'Give a page its colours', end: 'A page in your own colours that is easy to read.', start: PAGE, code: '<style>\n  body { background: beige; }\n  h1 { color: green; }\n</style>\n<h1>Science Club</h1>', shows: 'A green heading on a light page',
    change: ['Choose two colours of your own.', 'Dark words on a light page, or light on dark'],
    add: ['Make a button people can tap easily.', 'button {\n  font-size: ____px;\n  padding: ____px;\n}', 'button {\n  font-size: 20px;\n  padding: 12px;\n}'],
    yours: { choices: ['a church page', 'a food page', 'a sports page'], frame: 'body { background: ____; }\nh1 { color: ____; }\np { font-size: ____px; }', sample: 'body { background: white; }\nh1 { color: darkred; }\np { font-size: 18px; }' },
    stuck: 'End every rule with a semicolon ; and close it with }',
    tests: [['Read it from two steps away', 'The words are still clear'], ['Open it on a phone', 'Nothing goes off the side'], ['Take out one }', 'Some colours stop working. Put it back']],
    next: { title: 'Put the counting button in order', goal: 'The button counts every tap.', lines: ['<button id="tap">Tap</button>', '<script>', 'let taps = 0;', 'tap.onclick = () => {', '  taps = taps + 1;', '  tap.textContent = taps;', '};', '</script>'], shows: 'The button shows 1, then 2, then 3', mine: 'Count goals, claps or visitors.' },
  },
  app: {
    title: 'An app that answers', end: 'A small app that answers the person who uses it.', start: PAGE, code: '<input id="who">\n<button id="go">Go</button>\n<p id="out"></p>\n<script>\ngo.onclick = () => {\n  out.textContent = "Hi " + who.value;\n};\n</script>', shows: 'Type Ada, tap Go: Hi Ada',
    change: ['Say something kinder than Hi.', 'New words before the name'],
    add: ['Help people who type nothing. Put it above the out line.', 'if (who.value === "") {\n  out.textContent = "____";\n  return;\n}', 'if (who.value === "") {\n  out.textContent = "Type your name";\n  return;\n}'],
    yours: { choices: ['a tip of the day', 'a name badge', 'a thank-you card'], frame: 'go.onclick = () => {\n  out.textContent = "____" + who.value;\n};', sample: 'go.onclick = () => {\n  out.textContent = "Thank you, " + who.value;\n};' },
    stuck: 'The id in the page and the name in the script must match.',
    tests: [['Type a name and tap', 'The name shows'], ['Type nothing and tap', 'Your message shows'], ['Tap twice', 'It still works']],
    next: { title: 'Put the price app in order', goal: 'Type a price and it shows the cost of three.', lines: ['<input id="price">', '<button id="go">Buy 3</button>', '<p id="out"></p>', '<script>', 'go.onclick = () => {', '  out.textContent = price.value * 3;', '};', '</script>'], shows: 'Type 200, tap Buy 3: 600', mine: 'Sell something else, and change the number.' },
  },
} satisfies Partial<Record<Idea, Guided>>;

const move = {
  title: 'Send the cat on a trip', end: 'A cat that goes exactly where you send it.', start: BLOCKS, code: 'when flag clicked\ngo to x: 0 y: 0\nglide 1 secs to x: 100 y: 0\nglide 1 secs to x: 100 y: 100', shows: 'The cat goes right, then up.',
  change: ['Make it go left, then down.', 'x: -100 y: 0, then x: -100 y: -100'],
  add: ['Bring the cat back home.', 'glide 1 secs to x: ____ y: ____', 'glide 1 secs to x: 0 y: 0'],
  yours: { choices: ['home to school', 'a bus trip', 'a flying bird'], frame: 'go to x: ____ y: ____\nglide ____ secs to x: ____ y: ____\nglide ____ secs to x: ____ y: ____', sample: 'go to x: -200 y: 0\nglide 2 secs to x: 0 y: 50\nglide 2 secs to x: 200 y: 0' },
  stuck: 'x is left and right. y is up and down.',
  tests: [['Click the flag twice', 'It starts from the middle each time'], ['Change y: 100 to y: 180', 'It goes nearly to the top'], ['Make 1 secs into 5 secs', 'It moves slowly']],
  next: { title: 'Put the square trip in order', goal: 'The cat goes round a square and comes home.', lines: ['when flag clicked', 'go to x: 0 y: 0', 'glide 1 secs to x: 100 y: 0', 'glide 1 secs to x: 100 y: 100', 'glide 1 secs to x: 0 y: 100', 'glide 1 secs to x: 0 y: 0'], shows: 'Right, up, left, then home', mine: 'Make the trip bigger, or change its shape.' },
} satisfies Guided;
const repeat = {
  title: 'Walk round a square', end: 'A cat that walks round a square with three blocks, not eight.', start: BLOCKS, code: 'when flag clicked\nrepeat 4\n   move 100 steps\n   turn 90 degrees', shows: 'The cat walks round a square.',
  change: ['Make it walk round two times.', 'repeat 8'],
  add: ['Do one more thing at each corner.', 'repeat 4\n   move 100 steps\n   turn 90 degrees\n   ____', 'play sound meow, or say Hi! for 1 secs, inside the repeat'],
  yours: { choices: ['a dance', 'a spinning star', 'a clapping hand'], frame: 'repeat ____\n   ____\n   wait ____ secs', sample: 'repeat 10\n   next costume\n   wait 0.2 secs' },
  stuck: 'Blocks outside the repeat happen only once.',
  tests: [['repeat 1', 'Only one side'], ['repeat 2', 'Half of the square'], ['Take out the turn', 'It walks straight on']],
  next: { title: 'Put the triangle in order', goal: 'The cat walks round a triangle, then says Done!', lines: ['when flag clicked', 'repeat 3', '   move 100 steps', '   turn 120 degrees', 'say Done! for 2 secs'], shows: 'A triangle, then Done!', mine: 'Try 6 times with 60 degrees. What shape is it?' },
} satisfies Guided;
const SCRATCH = {
  block: {
    title: 'Bring the cat to life', end: 'A cat that greets people, then walks.', start: BLOCKS, code: 'when flag clicked\nsay Good morning! for 2 secs\nmove 50 steps\nsay Let us go! for 2 secs', shows: 'The cat greets you, walks, then speaks again.',
    change: ['Make the cat greet you by name.', 'The learner’s name inside the say block'],
    add: ['Make a sound before it walks.', 'play sound ____', 'play sound meow, above the move block'],
    yours: { choices: ['a dancer', 'a footballer', 'a market seller'], frame: 'when ____\nsay ____ for ____ secs\nmove ____ steps', sample: 'when flag clicked\nsay Buy my mangoes! for 2 secs\nmove 100 steps' },
    stuck: 'Blocks must touch. A gap stops the program.',
    tests: [['Click the flag twice', 'It runs two times'], ['Change 50 to 200', 'The cat walks further'], ['Pull one block away', 'The blocks under it do not run']],
    next: { title: 'Put the knock-knock joke in order', goal: 'The cat tells the start of a joke.', lines: ['when flag clicked', 'say Knock knock! for 2 secs', 'wait 1 secs', 'say It is me, the cat! for 2 secs', 'play sound meow'], shows: 'Two lines of the joke, then a meow', mine: 'Tell your own joke.' },
  },
  talk: {
    title: 'A cat that listens', end: 'A cat that asks a question and uses the answer.', start: BLOCKS, code: 'when flag clicked\nask What is your name? and wait\nsay join Hello (answer) for 2 secs', shows: 'You type Ada. The cat says Hello Ada.',
    change: ['Ask about their favourite food.', 'New question, and new words before the answer'],
    add: ['Say something special for rice.', 'if (answer) = ____ then\n   say ____ for 2 secs', 'if (answer) = rice then\n   say Me too! for 2 secs'],
    yours: { choices: ['a shop helper', 'a quiz master', 'a story teller'], frame: 'ask ____ and wait\nsay join ____ (answer) for ____ secs', sample: 'ask What do you want to buy? and wait\nsay join Here is your (answer) for 2 secs' },
    stuck: 'What they typed is inside the round answer block.',
    tests: [['Type your name', 'The cat says it'], ['Type nothing', 'Only Hello shows'], ['Type rice with a capital R', 'Scratch still knows it']],
    next: { title: 'Put the quiz in order', goal: 'It asks one question and marks the answer.', lines: ['when flag clicked', 'ask What is the capital of Edo? and wait', 'if (answer) = Benin City then', '   say Correct! for 2 secs', 'else', '   say Try again! for 2 secs'], shows: 'Correct! or Try again!', mine: 'Ask about your own state.' },
  },
  direction: move, move, count: repeat, repeat,
  event: {
    title: 'Drive the cat with keys', end: 'A cat you can drive with the keyboard.', start: BLOCKS, code: 'when right arrow key pressed\nchange x by 10\n\nwhen left arrow key pressed\nchange x by -10', shows: 'The cat goes the way you press.',
    change: ['Make the cat faster.', 'Bigger numbers, such as 20 and -20'],
    add: ['Make it jump.', 'when ____ key pressed\nchange y by ____\nwait 0.2 secs\nchange y by ____', 'when space key pressed\nchange y by 50\nwait 0.2 secs\nchange y by -50'],
    yours: { choices: ['drive a car', 'play a drum', 'switch on a light'], frame: 'when ____ key pressed\n____\n\nwhen this sprite clicked\n____', sample: 'when space key pressed\nplay sound drum\n\nwhen this sprite clicked\nnext costume' },
    stuck: 'Each key needs its own yellow start block.',
    tests: [['Press both arrows one after the other', 'It goes and comes back'], ['Hold the key down', 'It keeps moving'], ['Press a key you did not use', 'Nothing happens']],
    next: { title: 'Put the drum in order', goal: 'One tap makes the drum move and sound.', lines: ['when space key pressed', 'switch costume to hit', 'play sound drum', 'wait 0.2 secs', 'switch costume to rest'], shows: 'The drum is hit, sounds, then rests', mine: 'Use another instrument and another key.' },
  },
  score: {
    title: 'Count the points', end: 'A score that goes up when you click.', start: BLOCKS, code: 'when flag clicked\nset score to 0\n\nwhen this sprite clicked\nchange score by 1', shows: 'Each click adds 1 to the score.',
    change: ['Give 5 points for each click.', 'change score by 5'],
    add: ['Win at 20 points. Put it under change score.', 'if (score) > ____ then\n   say ____ for 2 secs', 'if (score) > 19 then\n   say You win! for 2 secs'],
    yours: { choices: ['catch a mango', 'score a goal', 'pop a balloon'], frame: 'set ____ to 0\nwhen ____\nchange ____ by ____', sample: 'set goals to 0\nwhen this sprite clicked\nchange goals by 1' },
    stuck: 'Set the score to 0 at the start, or it keeps the old number.',
    tests: [['Click three times', 'It adds three times'], ['Click the flag again', 'The score goes back to 0'], ['Take out the set block', 'The old score stays. Put it back']],
    next: { title: 'Put the lives in order', goal: 'The player starts with 3 lives and loses one.', lines: ['when flag clicked', 'set lives to 3', 'wait until touching thorn', 'change lives by -1', 'say Be careful! for 2 secs'], shows: 'Lives goes from 3 to 2', mine: 'Choose what takes a life away in your game.' },
  },
  ownBlock: {
    title: 'Teach the cat to jump', end: 'A trick with its own name, ready to use any time.', start: BLOCKS, code: 'define jump\nchange y by 50\nwait 0.2 secs\nchange y by -50\n\nwhen flag clicked\njump\njump', shows: 'The cat jumps two times.',
    change: ['Make the jump higher.', 'Bigger numbers, the same up and down: 80 and -80'],
    add: ['Make a second trick.', 'define ____\n____\n____', 'define spin\nrepeat 4\nturn 90 degrees'],
    yours: { choices: ['a dance move', 'a football skill', 'a greeting'], frame: 'define ____\n____\n____\n\nwhen flag clicked\n____', sample: 'define wave\nnext costume\nwait 0.3 secs\n\nwhen flag clicked\nwave' },
    stuck: 'A new block does nothing until you use it under a start block.',
    tests: [['Use jump five times', 'It jumps five times'], ['Change the block once', 'Every jump changes'], ['Take jump out of the flag', 'It does not jump']],
    next: { title: 'Put the dance in order', goal: 'It makes a dance step and does it three times.', lines: ['define dance', 'turn 15 degrees', 'wait 0.2 secs', 'turn -15 degrees', 'when flag clicked', 'repeat 3', '   dance'], shows: 'The cat rocks three times', mine: 'Make your own dance step.' },
  },
} satisfies Partial<Record<Idea, Guided>>;

const prompt: Guided = {
  title: 'Ask AI well, then check it', end: 'A useful answer from AI that you have checked.', start: 'Your teacher types it into the class AI.', code: 'Make a quiz for JSS 1.\nTopic: Nigerian states.\n5 questions, 3 answers each.\nUse short words.', shows: 'Five questions you can use at once.',
  change: ['Make it about your best subject.', 'A new topic line. The other lines stay'],
  add: ['Ask for the answers too.', 'Put the right answers ____.', 'Put the right answers at the end.'],
  yours: { choices: ['a letter', 'a short story', 'a study plan'], frame: 'Make ____ for ____.\nTopic: ____.\nLength: ____.\nUse ____.', sample: 'Make a study plan for me.\nTopic: Mathematics.\nLength: five days.\nUse 30 minutes a day.' },
  stuck: 'Poor answer? Say who it is for and how long it must be.',
  tests: [['Check one fact in a book', 'It is true. AI can be wrong'], ['Read it to a friend', 'They understand every word'], ['Leave out who it is for', 'The answer gets worse']],
};

export const GUIDED: Partial<Record<Idea, Guided>> = { ...PYTHON, ...WEB, ...SCRATCH, prompt };

/** What one line of an example does, in plain words, for the teacher's copy and the lesson guide. */
const MEANINGS: ReadonlyArray<[RegExp, string]> = [
  // Python
  [/^import /, 'Brings in ready-made tools.'], [/^with open\(.*"a"\)/, 'Opens the file to add to it.'], [/^with open\(.*"w"\)/, 'Opens the file and wipes it clean.'], [/^with open\(/, 'Opens the file to read it.'],
  [/^\w+\.write\(/, 'Puts words in the file.'], [/^class /, 'Starts the plan for a new kind of thing.'], [/^def __init__/, 'Says what each new one must have.'], [/^self\.\w+ =/, 'Keeps this for this one only.'], [/^def /, 'Gives a name to the steps below.'],
  [/^return /, 'Sends the answer back.'], [/^for .*range/, 'Repeats the lines moved in below.'], [/^for /, 'Takes each one in turn.'], [/^while /, 'Repeats until this is no longer true.'], [/^elif /, 'If not, checks this next.'], [/^else:/, 'If nothing above was true, do this.'],
  [/^if .*:$/, 'Checks if this is true.'], [/^try:/, 'Tries the lines moved in below.'], [/^except /, 'If that goes wrong, do this.'], [/^\w+\.append\(/, 'Adds one more to the list.'], [/^\w+\.remove\(/, 'Takes this off the list.'],
  [/^print\(.*read\(/, 'Reads the file and shows it.'], [/^print\(len\(/, 'Shows how many there are.'], [/^print\(\w+\[/, 'Finds one and shows it.'], [/^print\(/, 'Shows this on the screen.'], [/^\w+ = int\(input/, 'Asks, then keeps the answer as a number.'], [/^\w+ = input/, 'Asks, then keeps the answer.'],
  [/^\w+ = "/, 'Keeps these words in a box with a name.'], [/^\w+ = random/, 'Picks a number by chance.'], [/^\w+ = \[/, 'Starts a list.'], [/^\w+ = \{/, 'Starts a list of names with their values.'], [/^"[^"]+": /, 'One name and its value.'], [/^\}[;,]?$/, 'Ends this part.'], [/^\w+ = [A-Z]\w*\(/, 'Makes one from the plan.'],
  [/^\w+ = .*[-+*/]/, 'Works it out and keeps the answer.'], [/^\w+ = /, 'Keeps this in a box with a name.'], [/^\w+\("/, 'Uses the steps with this name.'],
  // Web pages
  [/^<h1>/, 'The big heading.'], [/^<p id/, 'An empty place for the answer.'], [/^<p>/, 'A line of words.'], [/^<button/, 'A button to tap.'], [/^<input/, 'A box to type in.'], [/^<style>/, 'The colours and sizes start here.'], [/^<script>/, 'The code starts here.'], [/^<\//, 'Ends that part.'],
  [/^body \{/, 'Colours the whole page.'], [/^h1 \{/, 'Colours the heading.'], [/onclick/, 'When the button is tapped, do this.'], [/textContent/, 'Shows the answer on the page.'],
  // Scratch blocks
  [/^when flag/, 'Starts when you click the flag.'], [/^when .*key/, 'Starts when you press this key.'], [/^when this sprite/, 'Starts when you click the cat.'], [/^say join/, 'Says the words and the answer together.'], [/^say /, 'Shows a speech bubble.'], [/^ask /, 'Asks, then waits for an answer.'], [/^move /, 'Walks forward.'], [/^turn /, 'Turns round by this much.'],
  [/^go to /, 'Goes to this place at once.'], [/^glide /, 'Moves there slowly.'], [/^repeat /, 'Does the blocks inside again and again.'], [/^change x/, 'Moves right, or left with a minus.'], [/^change y/, 'Moves up, or down with a minus.'], [/^change /, 'Adds this to the number.'], [/^set /, 'Starts the number here.'], [/^wait /, 'Waits before the next block.'], [/^define /, 'Makes a new block with this name.'], [/^play sound/, 'Plays a sound.'], [/^jump/, 'Uses the new block.'],
  // A prompt
  [/^Make /, 'Says what we want and who it is for.'], [/^Topic/, 'Says what it is about.'], [/^\d+ questions/, 'Says how much we want.'], [/^Use /, 'Says how it must sound.'],
];
export const lineMeaning = (line: string): string => MEANINGS.find(([shape]) => shape.test(line.trim()))?.[1] ?? '';
export const codeLines = (code: string): string[] => code.split('\n').filter((line) => line.trim());
