/** What the Playground opens with. */
export const STARTER_CODE: Record<string, string> = {
  python:     `print("Hello, Rillcod! 🚀")\n\nfor i in range(5):\n    print(f"Step {i+1}: Keep coding! 💪")`,
  javascript: `console.log("Hello from Rillcod! 🚀");\n\nconst greet = (name) => console.log(\`Hey \${name}, you're awesome! 🌟\`);\ngreet("Coder");`,
  html:       `<!DOCTYPE html>\n<html>\n<head><style>\nbody{background:#0f172a;color:white;font-family:sans-serif;display:flex;justify-content:center;align-items:center;height:100vh;margin:0}\n.card{background:rgba(255,255,255,.05);padding:2rem;border-radius:1.5rem;border:1px solid rgba(255,255,255,.1);text-align:center}\nh1{color:#8b5cf6;margin:0 0 .5rem}\n.btn{background:#8b5cf6;color:white;border:none;padding:.75rem 2rem;border-radius:.75rem;font-weight:bold;cursor:pointer;margin-top:1rem}\n</style></head>\n<body><div class="card">\n  <h1>🚀 Rillcod Studio</h1>\n  <p>Edit this code to see changes live!</p>\n  <button class="btn" onclick="this.textContent='🎉 Clicked!'">Click Me!</button>\n</div></body></html>`,
  robotics:   `# 🤖 Control your robot!\nrobot.forward(100)\nrobot.turnRight(90)\nrobot.forward(100)\nrobot.turnRight(90)\nrobot.forward(100)\nrobot.turnRight(90)\nrobot.forward(100)\nrobot.turnRight(90)`,
  blockly:    '',
};
