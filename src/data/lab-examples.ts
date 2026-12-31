/**
 * Things a learner can make in the Playground, from easy to harder. Each one says what to make, then takes
 * small steps. A step ticks itself when `done` is true of the code; `show` is there for anyone who is stuck.
 */
export type IdeaStep = { say: string; show: string; done: RegExp };
export type Idea = { name: string; desc: string; level: 1 | 2 | 3; code: string; steps: IdeaStep[]; more: string[]; /** Stars on the floor for the robot to reach. */ goals?: Array<[number, number]> };

export const LAB_EXAMPLES: Record<string, Idea[]> = {
  scratch: [
    { name: "Draw a square", desc: "Move, turn and repeat", level: 1, code: "when green flag clicked\nerase all\npen down\nmove (100) steps\nturn right (90) degrees", steps: [
      { say: "Put a \"repeat 4\" round \"move\" and \"turn right\". It is in Control.", show: "repeat (4)\n  move (100) steps\n  turn right (90) degrees", done: /repeat \(4\)\n\s+move/ },
      { say: "Give the pen a colour, from Pen.", show: "set pen color to [red]", done: /set pen color to/ },
      { say: "Make the robot say it is finished, from Looks.", show: "say [I drew a square!] for (2) seconds", done: /say / },
    ], more: ["Make a triangle: repeat 3 and turn 120.","Make a star: repeat 5 and turn 144."] },
    { name: "Walk on the beach", desc: "Make somebody walk and turn back", level: 1, code: "backdrop [Beach]\n\nsprite [Girl] look [girl] at x: (-150) y: (-70) size (130)\nwhen green flag clicked\nset rotation style [left-right]\nforever\n  move (5) steps", steps: [
      { say: "Her legs should move. Put \"next costume\" inside the forever, from Looks.", show: "forever\n  move (5) steps\n  next costume", done: /next costume/ },
      { say: "She walks too fast now. Add \"wait 0.1 seconds\" inside.", show: "wait (0.1) seconds", done: /wait \(0?\.\d+\) seconds/ },
      { say: "Stop her leaving the stage: add \"if on edge, bounce\".", show: "if on edge, bounce", done: /if on edge, bounce/ },
    ], more: ["Add a dog that walks behind her.","Make her say hello when you press her."] },
    { name: "Say hello by name", desc: "Ask a question and use the answer", level: 1, code: "when green flag clicked\nask [What is your name?] and wait", steps: [
      { say: "Say \"Hello\" and the answer together. Put \"join\" from Maths inside \"say\", and \"answer\" from Sensing inside \"join\".", show: "say (join [Hello ] (answer)) for (2) seconds", done: /say \(join \[[^\]]*\] \(answer\)\)/ },
      { say: "Ask one more question, like \"What food do you like?\"", show: "ask [What food do you like?] and wait", done: /ask [\s\S]*ask / },
      { say: "Play a sound at the end.", show: "start sound [win]", done: /(play|start) sound/ },
    ], more: ["Change the character to a girl, a boy or a cat."] },
    { name: "Dance party", desc: "Two dancers, music and lights", level: 1, code: "backdrop [Night]\n\nsprite [Girl] look [girl] at x: (-80) y: (-40) size (140)\nwhen green flag clicked\nforever\n  next costume\n  wait (0.3) seconds\n\nsprite [Boy] look [boy] at x: (80) y: (-40) size (140)", steps: [
      { say: "Press the boy under the stage and give him the same dance blocks.", show: "when green flag clicked\nforever\n  next costume\n  wait (0.3) seconds", done: /sprite \[Boy\][\s\S]*next costume/ },
      { say: "Add a drum beat: \"play sound drum until done\" inside a forever.", show: "play sound [drum] until done", done: /(play|start) sound \[(drum|clap|bell)\]/ },
      { say: "Make a dancer jump: \"change y by 20\", wait, \"change y by -20\".", show: "change y by (20)\nwait (0.2) seconds\nchange y by (-20)", done: /change y by \(\d+\)[\s\S]*change y by \(-\d+\)/ },
    ], more: ["Change colours with \"change color effect by 25\".","Add a goat that spins."] },
    { name: "My drum band", desc: "Press keys to play music", level: 1, code: "backdrop [Classroom]\n\nsprite [Drum] look [drum] at x: (0) y: (-40) size (180)\nwhen [a] key pressed\nnext costume\nplay sound [drum] until done\nnext costume", steps: [
      { say: "Make the key s play a clap.", show: "when [s] key pressed\nplay sound [clap] until done", done: /when \[s\] key pressed\n\s*(play|start) sound/ },
      { say: "Make the key d play a note, like note 60.", show: "when [d] key pressed\nplay note (60) for (0.5) beats", done: /when \[d\] key pressed\n\s*play note/ },
      { say: "Add two more keys with other notes: 62 and 64.", show: "when [f] key pressed\nplay note (62) for (0.5) beats", done: /play note \(62\)[\s\S]*play note \(64\)|play note \(64\)[\s\S]*play note \(62\)/ },
    ], more: ["Play \"Mary had a little lamb\": 64 62 60 62 64 64 64."] },
    { name: "Catch the mango", desc: "Your first game, with a score", level: 2, code: "backdrop [Grass]\n\nsprite [Basket] look [basket] at x: (0) y: (-140) size (100)\nwhen [right arrow] key pressed\nchange x by (20)\n\nsprite [Mango] look [mango] at x: (0) y: (160) size (100)\nwhen green flag clicked\nset [score] to (0)\nforever\n  change y by (-6)\n  if <(y position) < (-170)> then\n    go to x: (pick random (-200) to (200)) y: (160)", steps: [
      { say: "The basket only goes right. Press Basket, then add the left arrow with \"change x by -20\".", show: "when [left arrow] key pressed\nchange x by (-20)", done: /when \[left arrow\] key pressed\n\s*change x by \(-/ },
      { say: "Press Mango. Inside the forever, add \"if touching Basket\" and \"change score by 1\".", show: "if <touching [Basket] ?> then\n  change [score] by (1)", done: /if <touching \[Basket\] \?> then\n\s+(.*\n\s+)?change \[score\] by/ },
      { say: "After the score goes up, send the mango back to the top.", show: "go to x: (pick random (-200) to (200)) y: (160)", done: /go to x:[\s\S]*go to x:/ },
      { say: "Play the coin sound when you catch one.", show: "start sound [coin]", done: /(play|start) sound/ },
    ], more: ["Make it faster: change -6 to -10.","End the game when the score is 10.","Add a second fruit."] },
    { name: "Keke rush", desc: "Dodge the cars on the road", level: 2, code: "backdrop [City]\n\nsprite [Keke] look [keke] at x: (-170) y: (-135) size (90)\nwhen [up arrow] key pressed\nset y to (-105)\n\nwhen [down arrow] key pressed\nset y to (-155)\n\nsprite [Car] look [car] at x: (240) y: (-155) size (90)\nwhen green flag clicked\npoint in direction (-90)\nset rotation style [left-right]\nforever\n  move (8) steps", steps: [
      { say: "The car leaves and never comes back. In its forever: if x position is less than -230, set x to 240.", show: "if <(x position) < (-230)> then\n  set x to (240)", done: /if <\(x position\) < \(-\d+\)> then\n\s+(.*\n\s+)?(set x to|go to x)/ },
      { say: "Give one point each time the car comes back.", show: "change [score] by (1)", done: /change \[score\] by/ },
      { say: "If the car is touching Keke, stop all.", show: "if <touching [Keke] ?> then\n  stop [all]", done: /if <touching \[Keke\] \?> then\n(\s+.*\n)*?\s+stop \[all\]/ },
    ], more: ["Let the car choose a lane: set y to -105 or -155.","Say \"Crash!\" before it stops."] },
    { name: "Fish and shark", desc: "Swim away before you are eaten", level: 2, code: "backdrop [Under water]\n\nsprite [Fish] look [fish] at x: (0) y: (0) size (80)\nwhen green flag clicked\nset rotation style [left-right]\nforever\n  point towards [mouse pointer]\n  move (6) steps\n\nsprite [Shark] look [shark] at x: (-190) y: (100) size (100)\nwhen green flag clicked\nset rotation style [left-right]\nforever\n  point towards [Fish]", steps: [
      { say: "The shark only looks at the fish. Press Shark and make it move 2 steps.", show: "move (2) steps", done: /point towards \[Fish\]\n\s+move/ },
      { say: "Open and close its mouth with \"next costume\" and a small wait.", show: "next costume\nwait (0.1) seconds", done: /sprite \[Shark\][\s\S]*next costume/ },
      { say: "If the shark is touching the fish, say \"Yum!\" and stop all.", show: "if <touching [Fish] ?> then\n  say [Yum!] for (1) seconds\n  stop [all]", done: /touching \[Fish\] \?>[\s\S]*stop \[all\]/ },
    ], more: ["Count how many seconds you live, with \"timer\".","Add coins for the fish to collect."] },
    { name: "Quiz show", desc: "Ask, check and count the score", level: 2, code: "backdrop [Classroom]\n\nsprite [Teacher] look [girl] at x: (-150) y: (-60) size (150)\nwhen green flag clicked\nset [score] to (0)\nask [What is the capital of Edo State?] and wait\nif <(answer) = [Benin City]> then\n  say [Correct!] for (1) seconds", steps: [
      { say: "Give a point when the answer is right.", show: "change [score] by (1)", done: /change \[score\] by/ },
      { say: "Use \"if, else\" so a wrong answer hears \"Not that one\".", show: "if <(answer) = [Benin City]> then\n  say [Correct!] for (1) seconds\nelse\n  say [Not that one] for (1) seconds", done: /\nelse\n\s+say/ },
      { say: "Ask one more question of your own.", show: "ask [How many days are in a week?] and wait", done: /ask [\s\S]*ask / },
      { say: "At the end, say the score.", show: "say (join [Your score is ] (score))", done: /say \(join [^\n]*\(score\)\)/ },
    ], more: ["Play the win sound when the score is full."] },
    { name: "A story for two", desc: "Characters who talk to each other", level: 2, code: "backdrop [Beach]\n\nsprite [Ada] look [girl] at x: (-120) y: (-80) size (130)\nwhen green flag clicked\nsay [Tobi, look at the sea!] for (2) seconds\nbroadcast [answer Ada]\n\nsprite [Tobi] look [boy] at x: (120) y: (-80) size (130)", steps: [
      { say: "Press Tobi. When he receives \"answer Ada\", he should speak.", show: "when I receive [answer Ada]\nsay [It is so big!] for (2) seconds", done: /when I receive \[answer Ada\]\n\s*(say|think)/ },
      { say: "Move somebody while the story goes on, with \"glide\".", show: "glide (2) secs to x: (0) y: (-80)", done: /glide \(/ },
      { say: "Change the place: \"switch backdrop to Night\".", show: "switch backdrop to [Night]", done: /switch backdrop to/ },
    ], more: ["Add a third character with a surprise.","Tell a story you know from home."] },
    { name: "Bounce and break", desc: "Keep the ball in the air", level: 3, code: "backdrop [Space]\n\nsprite [Paddle] look [paddle] at x: (0) y: (-150) size (110)\nwhen green flag clicked\nforever\n  set x to (mouse x)\n\nsprite [Ball] look [ball] at x: (0) y: (60) size (70)\nwhen green flag clicked\npoint in direction (140)\nforever\n  move (7) steps\n  if on edge, bounce", steps: [
      { say: "Press Ball. If it is touching Paddle, point in a new direction: 180 minus direction.", show: "if <touching [Paddle] ?> then\n  point in direction ((180) - (direction))", done: /touching \[Paddle\] \?>[\s\S]*point in direction \(\(180\) - \(direction\)\)/ },
      { say: "Move it away at once, so it does not stick: move 15 steps.", show: "move (15) steps", done: /point in direction \(\(180\)[^\n]*\n\s+move/ },
      { say: "Give a point for every bounce.", show: "change [score] by (1)", done: /change \[score\] by/ },
      { say: "If the ball falls below -165, stop all.", show: "if <(y position) < (-155)> then\n  stop [all]", done: /if <\(y position\) < \(-\d+\)> then\n(\s+.*\n)*?\s+stop \[all\]/ },
    ], more: ["Make the ball faster as the score grows.","Add a second ball."] },
    { name: "Space defender", desc: "Clones, a laser and a score", level: 3, code: "backdrop [Space]\n\nsprite [Rocket] look [rocket] at x: (-190) y: (0) size (90)\nwhen green flag clicked\nforever\n  set y to (mouse y)\n\nsprite [Monster] look [monster] at x: (230) y: (0) size (60)\nwhen green flag clicked\nhide\nforever\n  create clone of myself\n  wait (1.5) seconds\n\nwhen I start as a clone\nset y to (pick random (-150) to (150))\nshow\nrepeat until <(x position) < (-220)>\n  change x by (-4)\ndelete this clone", steps: [
      { say: "Add a Star for the laser. When space is pressed, it goes to Rocket and glides to the right.", show: "when [space] key pressed\ngo to [Rocket]\nglide (0.6) secs to x: (240) y: (y position)", done: /go to \[Rocket\]\n[\s\S]*?(glide|move|change x)/ },
      { say: "Press Monster. In its loop: if touching Star, change score by 1.", show: "if <touching [Star] ?> then\n  change [score] by (1)", done: /touching \[Star[^\]]*\] \?>[\s\S]*change \[score\] by/ },
      { say: "After the point, delete this clone.", show: "delete this clone", done: /change \[score\] by \([^\n]*\n\s+delete this clone/ },
      { say: "Play the laser sound.", show: "start sound [laser]", done: /sound \[laser\]/ },
    ], more: ["Lose a life when a monster gets past.","Make monsters faster after 10 points."] },
    { name: "Flower painter", desc: "Make your own block and draw with it", level: 3, code: "define [petal]\nrepeat (2)\n  repeat (30)\n    move (4) steps\n    turn right (3) degrees\n  turn right (90) degrees\n\nwhen green flag clicked\nerase all\nhide\npen down\ndo [petal]\n", steps: [
      { say: "Do the petal 8 times, and turn right 45 each time.", show: "repeat (8)\n  do [petal]\n  turn right (45) degrees", done: /repeat \((\d+)\)\n\s+(turn right [^\n]*\n\s+)?do \[petal\]/ },
      { say: "Change the pen colour a little for each petal.", show: "change pen color by (15)", done: /change pen color by/ },
      { say: "Make the lines thicker.", show: "set pen size to (6)", done: /set pen size to/ },
    ], more: ["Draw three flowers in different places."] },
  ],
  python: [
    { name: "Talk to me", desc: "Ask a question and answer back", level: 1, code: "name = input(\"What is your name? \")\nfood = input(\"What food do you like? \")\n\nprint(\"Hello\", name)\nprint(\"I like\", food, \"too!\")\n", steps: [
      { say: "Ask one more question and keep the answer in a box called age.", show: "age = input(\"How old are you? \")", done: /^\s*\w+\s*=\s*input\([\s\S]*^\s*\w+\s*=\s*input\([\s\S]*^\s*\w+\s*=\s*input\(/m },
      { say: "Print a sentence that uses the new answer.", show: "print(\"You are\", age, \"years old\")", done: /print\([^)\n]*,\s*(?!name\b|food\b)[a-z_]\w*/ },
      { say: "Say goodbye at the end, by name.", show: "print(\"Bye,\", name)", done: /bye/i },
    ], more: ["Make it answer in Pidgin or your own language."] },
    { name: "Times table", desc: "A loop that does the work for you", level: 1, code: "number = int(input(\"Which times table? \"))\n\nfor step in range(1, 13):\n    print(number, \"x\", step, \"=\", number * step)\n", steps: [
      { say: "Make it go up to 20.", show: "for step in range(1, 21):", done: /range\(1,\s*21\)/ },
      { say: "Print a line at the top that says which table it is.", show: "print(\"The\", number, \"times table\")", done: /^print\(/m },
      { say: "Print \"Well done!\" after the last line, outside the loop.", show: "print(\"Well done!\")", done: /for [\s\S]*\nprint\(/ },
    ], more: ["Print only the even answers."] },
    { name: "Draw with a turtle", desc: "Python that draws on the screen", level: 1, code: "import turtle\n\npen = turtle.Turtle()\npen.color(\"green\")\n\nfor side in range(4):\n    pen.forward(100)\n    pen.right(90)\n", steps: [
      { say: "Change the square to a triangle: 3 sides, and turn 120.", show: "for side in range(3):\n    pen.forward(100)\n    pen.right(120)", done: /range\(3\)[\s\S]*(right|left)\(120\)/ },
      { say: "Make the line thicker.", show: "pen.pensize(6)", done: /\.(pensize|width)\(/ },
      { say: "Lift the pen, go to another place, and draw something else.", show: "pen.penup()\npen.goto(-120, 0)\npen.pendown()", done: /\.penup\(\)[\s\S]*\.goto\([\s\S]*\.pendown\(\)/ },
    ], more: ["Draw your first letter.","Draw a house."] },
    { name: "Emoji pattern", desc: "Repeat words to make a picture", level: 1, code: "size = 5\n\nfor row in range(1, size + 1):\n    print(\"⭐\" * row)\n", steps: [
      { say: "Make it bigger: change size to 8.", show: "size = 8", done: /size = ([6-9]|\d\d)/ },
      { say: "Use a different picture.", show: "print(\"🥭\" * row)", done: /print\("(?!⭐)[^"]+" \* row\)/ },
      { say: "Add a second loop that goes back down.", show: "for row in range(size, 0, -1):\n    print(\"⭐\" * row)", done: /range\([^)]*,\s*-1\)/ },
    ], more: ["Make a tree with spaces in front."] },
    { name: "Guess my number", desc: "Repeat until the answer is right", level: 2, code: "import random\n\nsecret = random.randint(1, 10)\nguess = 0\n\nwhile guess != secret:\n    guess = int(input(\"Guess a number from 1 to 10: \"))\n    if guess < secret:\n        print(\"Too small\")\n    elif guess > secret:\n        print(\"Too big\")\n\nprint(\"You got it!\")\n", steps: [
      { say: "Make a box called tries that begins at 0.", show: "tries = 0", done: /^tries = 0/m },
      { say: "Add 1 to tries for every guess, inside the loop.", show: "    tries = tries + 1", done: /^\s+tries\s*(=\s*tries\s*\+\s*1|\+=\s*1)/m },
      { say: "At the end, print how many tries it took.", show: "print(\"It took\", tries, \"tries\")", done: /print\([^\n]*tries/ },
    ], more: ["Make the number go up to 100.","Stop the game after 7 tries."] },
    { name: "Savings plan", desc: "Work out how long it takes to save", level: 2, code: "price = 15000\nweekly = int(input(\"How much can you save each week? \"))\nsaved = 0\nweeks = 0\n\nwhile weekly > 0 and saved < price:\n    saved = saved + weekly\n    weeks = weeks + 1\n    print(\"Week\", weeks, \"you have\", saved)\n\nprint(\"You can buy it after\", weeks, \"weeks\")\n", steps: [
      { say: "Change the price to something you want to buy.", show: "price = 45000", done: /^price = (?!15000\b)\d+/m },
      { say: "Ask for the name of the thing, and print it at the end.", show: "thing = input(\"What do you want to buy? \")", done: /=\s*input\([\s\S]*=\s*int\(input|=\s*int\(input\([\s\S]*=\s*input\(/ },
      { say: "Print how much money is left over.", show: "print(\"You will have\", saved - price, \"left\")", done: /saved - price/ },
    ], more: ["Add a bonus of 500 every 4 weeks."] },
    { name: "Capital city quiz", desc: "A list of questions and a score", level: 2, code: "quiz = {\n    \"Edo\": \"Benin City\",\n    \"Oyo\": \"Ibadan\",\n    \"Kano\": \"Kano\",\n}\nscore = 0\n\nfor state, capital in quiz.items():\n    answer = input(\"What is the capital of \" + state + \"? \")\n    if answer.strip().lower() == capital.lower():\n        print(\"Correct!\")\n        score = score + 1\n    else:\n        print(\"It is\", capital)\n\nprint(\"Your score is\", score, \"out of\", len(quiz))\n", steps: [
      { say: "Add two more states to the quiz.", show: "    \"Lagos\": \"Ikeja\",\n    \"Rivers\": \"Port Harcourt\",", done: /(":\s*"[^"]+"[\s\S]*?){5}/ },
      { say: "Count the questions, and print the number before each one.", show: "count = 0", done: /count\s*(=\s*count\s*\+\s*1|\+=\s*1)/ },
      { say: "At the end, print \"Full marks!\" when every answer is right.", show: "if score == len(quiz):\n    print(\"Full marks!\")", done: /score == len\(quiz\)/ },
    ], more: ["Mix the questions with random.shuffle."] },
    { name: "Rock, paper, scissors", desc: "Play against the computer", level: 2, code: "import random\n\nchoices = [\"rock\", \"paper\", \"scissors\"]\n\nme = input(\"rock, paper or scissors? \")\ncomputer = random.choice(choices)\nprint(\"I chose\", computer)\n\nif me == computer:\n    print(\"Same!\")\n", steps: [
      { say: "Say when you win. One way is: rock beats scissors.", show: "elif me == \"rock\" and computer == \"scissors\":\n    print(\"You win!\")", done: /elif me == ["']\w+["'] and computer == ["']\w+["']/ },
      { say: "Write the other two ways to win.", show: "elif me == \"paper\" and computer == \"rock\":\n    print(\"You win!\")", done: /(elif me ==[\s\S]*?){3}|elif[^\n]*or[^\n]*or/ },
      { say: "For everything else, the computer wins.", show: "else:\n    print(\"I win!\")", done: /^else:/m },
    ], more: ["Play 5 times with a loop and keep the score."] },
    { name: "Shop till", desc: "Add up a list and give change", level: 2, code: "prices = {\"rice\": 1500, \"chicken\": 2000, \"water\": 300}\ntotal = 0\n\nfor count in range(3):\n    item = input(\"What did they buy? \")\n    total = total + prices[item]\n\nprint(\"Total:\", total)\n", steps: [
      { say: "Add two more things the shop sells.", show: "prices = {\"rice\": 1500, \"chicken\": 2000, \"water\": 300, \"bread\": 900, \"milk\": 700}", done: /(":\s*\d+[^}]*?){5}/ },
      { say: "If the item is not in the shop, say so.", show: "    if item not in prices:\n        print(\"We do not have that\")", done: /(not )?in prices/ },
      { say: "Ask how much money they gave, and print the change.", show: "paid = int(input(\"Money given: \"))\nprint(\"Change:\", paid - total)", done: /-\s*total/ },
    ], more: ["Take off 10% when the total is above 5000."] },
    { name: "Secret code", desc: "Turn words into a code and back", level: 3, code: "letters = \"abcdefghijklmnopqrstuvwxyz\"\nkey = 3\n\nwords = input(\"Your secret: \").lower()\ncode = \"\"\n\nfor letter in words:\n    place = letters.index(letter)\n    code = code + letters[(place + key) % 26]\n\nprint(code)\n", steps: [
      { say: "A space stops the program. Keep anything that is not a letter as it is.", show: "    if letter not in letters:\n        code = code + letter\n        continue", done: /if letter (not )?in letters/ },
      { say: "Put the work in a function called hide(words, key).", show: "def hide(words, key):", done: /def \w+\(\w+,\s*\w+\)/ },
      { say: "Turn the code back into words: use the same function with -key.", show: "print(hide(code, -key))", done: /-\s*key/ },
    ], more: ["Let the person choose the key."] },
    { name: "Guess the word", desc: "Letters, a list and a few lives", level: 3, code: "import random\n\nword = random.choice([\"mango\", \"keyboard\", \"lagos\", \"robot\"])\nfound = []\nlives = 6\n\nwhile lives > 0:\n    print(\" \".join(letter if letter in found else \"_\" for letter in word))\n    guess = input(\"A letter: \")\n    found.append(guess)\n    lives = lives - 1\n", steps: [
      { say: "Only lose a life when the letter is not in the word.", show: "    if guess not in word:\n        lives = lives - 1", done: /if guess not in word/ },
      { say: "Stop when every letter is found.", show: "    if all(letter in found for letter in word):\n        print(\"You win!\")\n        break", done: /break/ },
      { say: "Add three words of your own.", show: "word = random.choice([\"mango\", \"keyboard\", \"lagos\", \"robot\", \"jollof\", \"python\", \"school\"])", done: /choice\(\[("[^"]+",?\s*){7}/ },
    ], more: ["Show the lives left as hearts.","Let two people play."] },
  ],
  html: [
    { name: "About me", desc: "Your first page: change the words and colours", level: 1, code: "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>About me</title>\n<style>\n  body { font-family: sans-serif; background: #ecfeff; color: #164e63; max-width: 640px; margin: 0 auto; padding: 2rem 1rem; line-height: 1.6; }\n  h1 { color: #0e7490; }\n  li { margin-bottom: .5rem; }\n</style>\n</head>\n<body>\n  <h1>Hello, I am a builder</h1>\n  <p>I am learning to make websites.</p>\n  <h2>Things I like</h2>\n  <ul>\n    <li>Football</li>\n    <li>Drawing</li>\n    <li>Jollof rice</li>\n  </ul>\n</body>\n</html>", steps: [
      { say: "Change the big heading to your own words. Press \"Change the page\", then press the heading.", show: "<h1>I am Ada, and I build things</h1>", done: /<h1[^>]*>(?!Hello, I am a builder)[^<]+<\/h1>/ },
      { say: "Change the list to three things you really like.", show: "<li>Building robots</li>", done: /<ul[^>]*>(?![\s\S]*Football[\s\S]*Drawing[\s\S]*Jollof rice[\s\S]*<\/ul>)[\s\S]*<li/ },
      { say: "Add a picture with the Add button.", show: "<img src=\"...\" alt=\"My robot\">", done: /<img / },
      { say: "Give the page your own background colour.", show: "body { background: #fef3c7; }", done: /background(-color)?:\s*(?!#ecfeff)[#\w]/ },
    ], more: ["Add a button that says thank you.","Add a second list: things I can make."] },
    { name: "Birthday card", desc: "Colours, big words and movement", level: 1, code: "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>Birthday card</title>\n<style>\n  body { font-family: sans-serif; text-align: center; background: #fdf2f8; padding: 3rem 1rem; }\n  h1 { font-size: 2.6rem; color: #be185d; }\n  .cake { font-size: 6rem; }\n  @keyframes jump { 50% { transform: translateY(-20px); } }\n</style>\n</head>\n<body>\n  <h1>Happy birthday!</h1>\n  <p class=\"cake\">🎂</p>\n  <p>Have a wonderful day.</p>\n</body>\n</html>", steps: [
      { say: "Put a name on the card.", show: "<h1>Happy birthday, Mum!</h1>", done: /<h1[^>]*>(?!Happy birthday!<)[^<]+<\/h1>/ },
      { say: "Make the cake jump: add this to .cake.", show: ".cake { font-size: 6rem; animation: jump 1s infinite; }", done: /animation:\s*jump/ },
      { say: "Add a button that shows a surprise.", show: "<button onclick=\"this.textContent='🎉 Surprise! 🎉'\">Press me</button>", done: /<button/ },
    ], more: ["Make the background change colour slowly."] },
    { name: "My photo page", desc: "Pictures in neat boxes", level: 1, code: "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>My photos</title>\n<style>\n  body { font-family: sans-serif; margin: 0; padding: 1.5rem 1rem; background: #f8fafc; }\n  .photos { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 1rem; }\n  .photo { background: white; border-radius: 1rem; padding: 1rem; text-align: center; }\n  img { width: 100%; border-radius: .75rem; }\n</style>\n</head>\n<body>\n  <h1>My photos</h1>\n  <div class=\"photos\">\n    <div class=\"photo\"><p>My first picture</p></div>\n    <div class=\"photo\"><p>My second picture</p></div>\n  </div>\n</body>\n</html>", steps: [
      { say: "Add a picture to the first box.", show: "<img src=\"...\" alt=\"Our class\">", done: /<img / },
      { say: "Make a third box. Press a box and then Copy.", show: "<div class=\"photo\"><p>My third picture</p></div>", done: /(class="photo"[\s\S]*){3}/ },
      { say: "Give the boxes a border.", show: ".photo { border: 3px solid #2563eb; }", done: /border:\s*\d/ },
    ], more: ["Write a sentence under every picture."] },
    { name: "Our Film Website", desc: "A full page for your film: change the words", level: 2, code: "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>Our Film Name</title>\n<style>\n  /* Change these two colours to change the whole site */\n  :root { --main: #7c2d12; --light: #fff7ed; }\n  body { margin: 0; font-family: sans-serif; line-height: 1.6; color: #1f2937; background: var(--light); }\n  nav { background: var(--main); padding: 1rem; display: flex; flex-wrap: wrap; gap: 1rem; }\n  nav a { color: white; text-decoration: none; font-weight: bold; }\n  section { max-width: 760px; margin: 0 auto; padding: 2rem 1rem; }\n  h1 { font-size: 2.2rem; margin: 0; }\n  h2 { color: var(--main); }\n  img { max-width: 100%; border-radius: 1rem; }\n  .button { display: inline-block; background: var(--main); color: white; padding: .9rem 1.4rem; border-radius: .75rem; font-weight: bold; text-decoration: none; }\n</style>\n</head>\n<body>\n<nav>\n  <a href=\"#home\">Home</a>\n  <a href=\"#built\">How we built it</a>\n  <a href=\"#team\">Our team</a>\n</nav>\n\n<section id=\"home\">\n  <h1>Our Film Name</h1>\n  <p>Say what your story is about in one exciting sentence.</p>\n  <!-- Ask your teacher for the YouTube link of your film -->\n  <a class=\"button\" href=\"https://youtu.be/PUT-YOUR-FILM-HERE\">▶ Watch our film</a>\n</section>\n\n<section id=\"built\">\n  <h2>How we built it</h2>\n  <ol>\n    <li>We wrote the story.</li>\n    <li>We drew every scene.</li>\n    <li>We made the pictures and clips with AI.</li>\n    <li>We recorded our own voices.</li>\n  </ol>\n  <p>The hardest part was ...</p>\n</section>\n\n<section id=\"team\">\n  <h2>Our team</h2>\n  <p>Writer, director, voice, editor: what did each person do?</p>\n  <p>Some pictures and videos here were made with AI.</p>\n</section>\n</body>\n</html>", steps: [
      { say: "Put the real name of your film.", show: "<h1>The Lost Mango</h1>", done: /<h1[^>]*>(?!Our Film Name)[^<]+<\/h1>/ },
      { say: "Change the colour of the whole site: --main at the top.", show: "--main: #1d4ed8;", done: /--main:\s*(?!#7c2d12)[#\w]/ },
      { say: "Put the YouTube link of your film.", show: "href=\"https://youtu.be/abcdefghijk\"", done: /youtu\.be\/(?!PUT-YOUR)/ },
      { say: "Say who did what in the team.", show: "<p>Ada wrote it. Tobi was the voice.</p>", done: /^(?![\s\S]*what did each person do\?)[\s\S]*id="team"/ },
    ], more: ["Add a picture from the film.","Add a part for the next film."] },
    { name: "One-question quiz", desc: "Buttons that answer back", level: 2, code: "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>Quiz</title>\n<style>\n  body { font-family: sans-serif; text-align: center; padding: 2rem 1rem; background: #fefce8; color: #1f2937; }\n  button { font-size: 1.1rem; padding: .8rem 1.4rem; margin: .4rem; border: 0; border-radius: .75rem; background: #166534; color: white; }\n  #answer { font-size: 1.3rem; font-weight: bold; }\n</style>\n</head>\n<body>\n  <h1>What does a loop do?</h1>\n  <button onclick=\"say(true)\">Repeats steps</button>\n  <button onclick=\"say(false)\">Saves a picture</button>\n  <p id=\"answer\"></p>\n<script>\n  function say(right) {\n    const box = document.getElementById(\"answer\");\n    box.textContent = right ? \"Correct!\" : \"Not that one. Try again.\";\n  }\n</script>\n</body>\n</html>", steps: [
      { say: "Write your own question.", show: "<h1>Which planet do we live on?</h1>", done: /<h1[^>]*>(?!What does a loop do\?)[^<]+<\/h1>/ },
      { say: "Add a third button with a wrong answer.", show: "<button onclick=\"say(false)\">Plays a song</button>", done: /(<button[\s\S]*){3}/ },
      { say: "Count the points in a box called score.", show: "let score = 0;", done: /let score\s*=\s*0/ },
      { say: "Add 1 to the score when the answer is right.", show: "if (right) score = score + 1;", done: /score\s*(=\s*score\s*\+\s*1|\+=\s*1|\+\+)/ },
    ], more: ["Ask three questions, one after the other."] },
    { name: "Click counter", desc: "A page that remembers a number", level: 2, code: "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>Counter</title>\n<style>\n  body { font-family: sans-serif; text-align: center; padding: 3rem 1rem; }\n  #number { font-size: 5rem; font-weight: bold; }\n  button { font-size: 1.2rem; padding: .9rem 1.6rem; border: 0; border-radius: 1rem; background: #1d4ed8; color: white; }\n</style>\n</head>\n<body>\n  <p id=\"number\">0</p>\n  <button onclick=\"add(1)\">Add 1</button>\n<script>\n  let number = 0;\n  function add(many) {\n    number = number + many;\n    document.getElementById(\"number\").textContent = number;\n  }\n</script>\n</body>\n</html>", steps: [
      { say: "Add a button that takes 1 away.", show: "<button onclick=\"add(-1)\">Take 1</button>", done: /add\(-1\)/ },
      { say: "Add a button that goes back to 0.", show: "<button onclick=\"add(-number)\">Start again</button>", done: /add\(-number\)|number = 0;\s*[\s\S]*number = 0/ },
      { say: "When the number is above 9, make it red.", show: "document.getElementById(\"number\").style.color = number > 9 ? \"red\" : \"black\";", done: /number >=? ?\d+/ },
    ], more: ["Make a game: how many presses in 10 seconds?"] },
    { name: "Our club page", desc: "A menu, a list and a table", level: 2, code: "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>Our club</title>\n<style>\n  body { font-family: sans-serif; margin: 0; line-height: 1.6; }\n  header { background: #166534; color: white; padding: 2rem 1rem; text-align: center; }\n  section { max-width: 700px; margin: 0 auto; padding: 1.5rem 1rem; }\n  table { width: 100%; border-collapse: collapse; }\n  td, th { border: 1px solid #cbd5e1; padding: .6rem; text-align: left; }\n</style>\n</head>\n<body>\n<header>\n  <h1>Coding Club</h1>\n  <p>We build things every week.</p>\n</header>\n<section id=\"days\">\n  <h2>When we meet</h2>\n  <table>\n    <tr><th>Day</th><th>What we do</th></tr>\n    <tr><td>Monday</td><td>Scratch games</td></tr>\n  </table>\n</section>\n</body>\n</html>", steps: [
      { say: "Add another day to the table.", show: "<tr><td>Thursday</td><td>Web pages</td></tr>", done: /(<tr>[\s\S]*){3}/ },
      { say: "Make a new part called \"How to join\".", show: "<section id=\"join\">\n  <h2>How to join</h2>\n  <p>Tell your teacher.</p>\n</section>", done: /(<section[\s\S]*){2}/ },
      { say: "Add a menu at the top with links to the two parts.", show: "<nav><a href=\"#days\">Days</a> <a href=\"#join\">Join</a></nav>", done: /(href="#\w+"[\s\S]*){2}/ },
    ], more: ["Add a picture of the club."] },
    { name: "To-do list", desc: "Add, tick and remember", level: 3, code: "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>My jobs</title>\n<style>\n  body { font-family: sans-serif; max-width: 480px; margin: 0 auto; padding: 2rem 1rem; }\n  input { font-size: 1rem; padding: .7rem; width: 65%; }\n  button { font-size: 1rem; padding: .7rem 1rem; }\n  li { padding: .5rem; font-size: 1.1rem; }\n  .done { text-decoration: line-through; color: gray; }\n</style>\n</head>\n<body>\n  <h1>My jobs</h1>\n  <input id=\"job\" placeholder=\"What must you do?\"> <button onclick=\"add()\">Add</button>\n  <ul id=\"jobs\"></ul>\n<script>\n  function add() {\n    const box = document.getElementById(\"job\");\n    const line = document.createElement(\"li\");\n    line.textContent = box.value;\n    document.getElementById(\"jobs\").appendChild(line);\n  }\n</script>\n</body>\n</html>", steps: [
      { say: "Empty the box after adding.", show: "box.value = \"\";", done: /box\.value\s*=\s*["']["']/ },
      { say: "Do nothing when the box is empty.", show: "if (!box.value) return;", done: /if \([^)]*box\.value/ },
      { say: "Tick a job when it is pressed.", show: "line.onclick = () => line.classList.toggle(\"done\");", done: /classList\.toggle\(["']done["']\)/ },
    ], more: ["Count the jobs that are left.","Remember the list with localStorage."] },
    { name: "Calculator", desc: "Buttons that do real sums", level: 3, code: "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>Calculator</title>\n<style>\n  body { font-family: sans-serif; display: grid; justify-content: center; padding: 2rem 1rem; }\n  #screen { background: #0f172a; color: white; font-size: 2rem; padding: 1rem; border-radius: .75rem; text-align: right; min-height: 1.4em; }\n  .keys { display: grid; grid-template-columns: repeat(4, 64px); gap: .5rem; margin-top: .75rem; }\n  button { font-size: 1.4rem; height: 60px; border: 0; border-radius: .75rem; background: #e2e8f0; }\n</style>\n</head>\n<body>\n  <div id=\"screen\"></div>\n  <div class=\"keys\">\n    <button onclick=\"put('7')\">7</button><button onclick=\"put('8')\">8</button><button onclick=\"put('9')\">9</button><button onclick=\"put('+')\">+</button>\n    <button onclick=\"put('4')\">4</button><button onclick=\"put('5')\">5</button><button onclick=\"put('6')\">6</button><button onclick=\"put('-')\">-</button>\n    <button onclick=\"work()\">=</button>\n  </div>\n<script>\n  const screen1 = document.getElementById(\"screen\");\n  function put(sign) { screen1.textContent += sign; }\n  function work() { screen1.textContent = Function(\"return \" + screen1.textContent)(); }\n</script>\n</body>\n</html>", steps: [
      { say: "Add the buttons 1, 2, 3 and 0.", show: "<button onclick=\"put('1')\">1</button>", done: /put\('1'\)[\s\S]*put\('2'\)[\s\S]*put\('3'\)|put\('0'\)[\s\S]*put\('1'\)/ },
      { say: "Add times (*) and divide (/).", show: "<button onclick=\"put('*')\">×</button>", done: /put\('\*'\)[\s\S]*put\('\/'\)|put\('\/'\)[\s\S]*put\('\*'\)/ },
      { say: "Add a C button that clears the screen.", show: "<button onclick=\"screen1.textContent = ''\">C</button>", done: /textContent\s*=\s*''/ },
    ], more: ["Give the sign buttons another colour."] },
  ],
  javascript: [
    { name: "Say many hellos", desc: "A list and a loop", level: 1, code: "const friends = [\"Ada\", \"Tobi\", \"Musa\"];\n\nfor (const friend of friends) {\n  console.log(\"Hello \" + friend);\n}\n", steps: [
      { say: "Add two friends of your own.", show: "const friends = [\"Ada\", \"Tobi\", \"Musa\", \"Efe\", \"Zainab\"];", done: /\[("[^"]+",?\s*){5,}\]/ },
      { say: "Show how many friends there are.", show: "console.log(friends.length);", done: /friends\.length/ },
      { say: "Say goodbye to each of them too.", show: "  console.log(\"Bye \" + friend);", done: /bye/i },
    ], more: ["Say hello in three languages."] },
    { name: "Ask and answer", desc: "Talk to the person using it", level: 1, code: "const name = prompt(\"What is your name?\");\nconsole.log(\"Hello \" + name);\n", steps: [
      { say: "Ask for a year of birth and turn it into a number.", show: "const born = Number(prompt(\"Which year were you born?\"));", done: /Number\(prompt\(/ },
      { say: "Work out the age.", show: "console.log(\"You are about \" + (2027 - born));", done: /20\d\d - \w+/ },
      { say: "Say something different to people who are 13 or older.", show: "if (2027 - born >= 13) console.log(\"You are a teenager\");", done: /if \(/ },
    ], more: ["Ask three questions and tell a story with them."] },
    { name: "Count down", desc: "Wait one second between words", level: 1, code: "let count = 3;\n\nfunction tick() {\n  console.log(count);\n  count = count - 1;\n  if (count > 0) setTimeout(tick, 500);\n  else console.log(\"Go!\");\n}\n\ntick();\n", steps: [
      { say: "Start from 5.", show: "let count = 5;", done: /let count = 5/ },
      { say: "Wait a whole second each time.", show: "setTimeout(tick, 1000)", done: /setTimeout\(tick, 1000\)/ },
      { say: "Say something at half way.", show: "if (count === 3) console.log(\"Get ready!\");", done: /if \(count ===? \d/ },
    ], more: ["Count up instead of down."] },
    { name: "Add up an order", desc: "A list of prices and a total", level: 2, code: "const order = [\n  { food: \"Jollof rice\", price: 1500 },\n  { food: \"Chicken\", price: 2000 },\n  { food: \"Water\", price: 300 },\n];\n\nlet total = 0;\nfor (const item of order) {\n  console.log(item.food, item.price);\n  total = total + item.price;\n}\nconsole.log(\"Total:\", total);\n", steps: [
      { say: "Add one more food to the order.", show: "  { food: \"Plantain\", price: 700 },", done: /(food:[\s\S]*){4}/ },
      { say: "Take away 10% when the total is above 3000.", show: "if (total > 3000) total = total * 0.9;", done: /total > 3000/ },
      { say: "Show the most costly food.", show: "order.sort((a, b) => b.price - a.price);\nconsole.log(\"Most costly:\", order[0].food);", done: /\.sort\(|Math\.max/ },
    ], more: ["Ask how much was paid and show the change."] },
    { name: "Grade finder", desc: "Turn a score into a grade", level: 2, code: "const score = Number(prompt(\"Your score, 0 to 100?\"));\n\nif (score >= 70) {\n  console.log(\"A\");\n} else {\n  console.log(\"Keep going\");\n}\n", steps: [
      { say: "Add B for 60 and above.", show: "} else if (score >= 60) {\n  console.log(\"B\");", done: /else if \(score >= 60\)/ },
      { say: "Add C for 50 and above.", show: "} else if (score >= 50) {\n  console.log(\"C\");", done: /else if \(score >= 50\)/ },
      { say: "Refuse a score above 100.", show: "if (score > 100) console.log(\"That is too high\");", done: /score > 100/ },
    ], more: ["Put it in a function called grade(score)."] },
    { name: "Guess my number", desc: "A game with a loop", level: 3, code: "const secret = Math.floor(Math.random() * 10) + 1;\nlet guess = 0;\n\nwhile (guess !== secret) {\n  guess = Number(prompt(\"Guess a number from 1 to 10\"));\n}\nconsole.log(\"You got it!\");\n", steps: [
      { say: "Say \"Too small\" or \"Too big\".", show: "  if (guess < secret) console.log(\"Too small\");\n  if (guess > secret) console.log(\"Too big\");", done: /guess < secret[\s\S]*guess > secret|guess > secret[\s\S]*guess < secret/ },
      { say: "Count the tries.", show: "let tries = 0;", done: /tries\s*(=\s*tries\s*\+\s*1|\+=\s*1|\+\+)/ },
      { say: "Show the tries at the end.", show: "console.log(\"Tries: \" + tries);", done: /console\.log\([^\n]*tries/ },
    ], more: ["Stop after 5 tries."] },
  ],
  robotics: [
    { name: "Drive a square", desc: "Forward and turn, four times", level: 1, code: "for side in range(4):\n    robot.forward(100)\n    robot.turnRight(90)\n", steps: [
      { say: "Give the line a colour.", show: "robot.setColor(\"red\")", done: /setColor\(/ },
      { say: "Make the square bigger: 150.", show: "    robot.forward(150)", done: /forward\((1[1-9]\d|[2-9]\d\d)\)/ },
      { say: "Now make a triangle: 3 sides, turn 120.", show: "for side in range(3):\n    robot.forward(150)\n    robot.turnRight(120)", done: /range\(3\)[\s\S]*turn(Right|Left)\(120\)/ },
    ], more: ["Make a shape with 8 sides. Turn 45."] },
    { name: "Collect the stars", desc: "Drive to all three stars", level: 1, code: "robot.forward(100)\n", steps: [
      { say: "Turn right and drive 100 to the second star.", show: "robot.turnRight(90)\nrobot.forward(100)", done: /turnRight\(90\)\s*\n\s*robot\.forward\(100\)/ },
      { say: "Turn right again and drive 200 to the last one.", show: "robot.turnRight(90)\nrobot.forward(200)", done: /forward\(200\)|(turnRight\(90\)[\s\S]*){2}forward\(100\)\s*\n\s*robot\.forward\(100\)/ },
    ], more: ["Do it with the pen up.","Do it by turning left only."], goals: [[100,0],[100,100],[-100,100]] },
    { name: "Write a letter", desc: "Draw the letter L, then your own", level: 1, code: "robot.turnRight(90)\nrobot.forward(120)\nrobot.turnLeft(90)\nrobot.forward(70)\n", steps: [
      { say: "Lift the pen, drive 60 to the right, and put the pen down.", show: "robot.penUp()\nrobot.forward(60)\nrobot.penDown()", done: /penUp\(\)[\s\S]*forward\([\s\S]*penDown\(\)/ },
      { say: "Draw the first letter of your name.", show: "robot.turnLeft(90)\nrobot.forward(120)", done: /penDown\(\)[\s\S]*(turn|forward)[\s\S]*(turn|forward)/ },
    ], more: ["Write your whole name."] },
    { name: "Draw a star", desc: "Five long lines", level: 2, code: "robot.setColor(\"orange\")\nfor point in range(5):\n    robot.forward(160)\n    robot.turnRight(144)\n", steps: [
      { say: "Use another colour.", show: "robot.setColor(\"purple\")", done: /setColor\("(?!orange)/ },
      { say: "Make the lines thicker.", show: "robot.setWidth(8)", done: /setWidth\(/ },
      { say: "Draw a second star next to the first.", show: "robot.penUp()\nrobot.forward(200)\nrobot.penDown()\nfor point in range(5):\n    robot.forward(80)\n    robot.turnRight(144)", done: /(for [\s\S]*){2}/ },
    ], more: ["Draw a night sky with 5 stars."] },
    { name: "Growing spiral", desc: "Each line is longer than the last", level: 2, code: "colors = [\"red\", \"blue\", \"green\", \"purple\"]\nfar = 10\n\nfor step in range(40):\n    robot.setColor(colors[step % 4])\n    robot.forward(far)\n    robot.turnRight(91)\n    far = far + 5\n", steps: [
      { say: "Change 91 to 121 and see a new shape.", show: "    robot.turnRight(121)", done: /turnRight\((?!91\))\d+\)/ },
      { say: "Use five colours.", show: "colors = [\"red\", \"blue\", \"green\", \"purple\", \"orange\"]", done: /\[("[^"]+",?\s*){5,}\]/ },
      { say: "Ask the person how many lines to draw.", show: "lines = int(input(\"How many lines? \"))", done: /int\(input\(/ },
    ], more: ["Try 59, 89 and 144."] },
    { name: "Draw a house", desc: "A square, a roof and a door", level: 2, code: "def square(size):\n    for side in range(4):\n        robot.forward(size)\n        robot.turnRight(90)\n\nsquare(120)\n", steps: [
      { say: "Add the roof: a triangle on top. Turn left 60 and drive.", show: "robot.turnLeft(60)\nrobot.forward(120)\nrobot.turnRight(120)\nrobot.forward(120)", done: /turnLeft\(60\)[\s\S]*turnRight\(120\)/ },
      { say: "Give the roof another colour.", show: "robot.setColor(\"red\")", done: /setColor\(/ },
      { say: "Use square() again to make a door or a window.", show: "square(30)", done: /(\nsquare\([\s\S]*){2}/ },
    ], more: ["Draw a street of three houses with a loop."] },
    { name: "Round the blocks", desc: "A longer road with five stars", level: 3, code: "def go(far, turn):\n    robot.forward(far)\n    robot.turnRight(turn)\n\ngo(120, 90)\n", steps: [
      { say: "Go down 80 to the second star.", show: "go(80, 90)", done: /go\(80,/ },
      { say: "Reach the third star, back on the left.", show: "go(120, -90)", done: /(\ngo\([\s\S]*){3}/ },
      { say: "Finish the last two stars the same way.", show: "go(80, -90)\ngo(120, 0)", done: /(\ngo\([\s\S]*){5}/ },
    ], more: ["Use a loop to make the road shorter to write."], goals: [[120,0],[120,80],[0,80],[0,160],[120,160]] },
    { name: "Flower", desc: "A petal inside a loop", level: 3, code: "def petal():\n    for part in range(2):\n        for step in range(9):\n            robot.forward(8)\n            robot.turnRight(10)\n        robot.turnRight(90)\n\npetal()\n", steps: [
      { say: "Draw 6 petals. Turn 60 after each one.", show: "for number in range(6):\n    petal()\n    robot.turnRight(60)", done: /range\(6\):\s*\n\s+petal\(\)/ },
      { say: "Give each petal its own colour from a list.", show: "colors = [\"red\", \"orange\", \"pink\", \"purple\", \"blue\", \"green\"]", done: /colors\s*=\s*\[[\s\S]*setColor\(colors/ },
      { say: "Add a green stem.", show: "robot.setColor(\"green\")\nrobot.turnRight(90)\nrobot.forward(150)", done: /setColor\("green"\)[\s\S]*forward\(1\d\d\)/ },
    ], more: ["Plant a garden of three flowers."] },
  ],
};

/** The idea a saved piece of work began from. */
export const ideaOf = (language: string, name: string | null | undefined): Idea | null => LAB_EXAMPLES[language]?.find((one) => one.name === name) ?? null;
export const LEVELS = { 1: 'Start here', 2: 'Next', 3: 'Big ones' } as const;
