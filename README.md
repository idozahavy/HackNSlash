# HackNSlash

A 3D character-action combat sandbox that runs in the browser, built with Babylon.js, Havok physics, TypeScript and Vite. Work in progress.

You fight waves of enemies with four melee weapons, guns and magic, chaining combos to raise a style rank. There is an arena and a larger open field with ruins to explore. It is played with keyboard and mouse, and also supports a gamepad.

## AI-generated

This project was generated with AI. The code, tests, design documents and 3D models were produced by AI tools under human direction.

## Run it

You need [Node.js](https://nodejs.org/).

```
npm install
npm run dev
```

Open http://localhost:5190 and click the game to capture the mouse. Add `?scene=field` to the URL to start in the field.

## Main controls

| Action | Keyboard + mouse | Gamepad |
|---|---|---|
| Move | WASD | Left stick |
| Attack (hold to charge) | Left mouse | X |
| Heavy attack | Right mouse | RB |
| Jump | Space | A |
| Guard | C or mouse back button | LB |
| Dodge | X | L3 |
| Lock on | G | R3 |
| Shoot | Middle mouse or V | B |
| Change melee weapon | Q | D-pad right |
| Change gun | R | D-pad down |
| Cast magic | 1-4 | Hold LT + face buttons |
| Pause | Esc | Start |

## Test

```
npm test
npm run lint
```

## License

[MIT](LICENSE). Anyone can use, change and share this project, including the 3D models, as long as the license notice stays with it. Dependencies keep their own licenses.

Because this project is AI-generated, parts of it may not be protected by copyright in some countries.
