# CallGuard

Follows a (made-up) student loan sales call line by line on Lunnoa: an agent judges each salesperson line, a workflow flags clear breaches, and unsure lines go to a person through Lunnoa's approval Requests.

<img width="1490" height="776" alt="Screenshot 2026-12-26 at 20 32 08" src="https://github.com/user-attachments/assets/c94f8b6a-3b84-44a7-aa5b-4e66a1a096b5" />

**This runs on a mock Lunnoa server, and the judge's answers are hand-written, not from an AI model.** I don't have access to a real server yet, so it shows the workflow, not the model's accuracy. All calls and rules are made up.

## Run it (Node 22.18+)

    npm install
    npm run app     # web page at http://localhost:3000
    npm run demo    # the same flow in the terminal
    npm test

## How it works

1. The agent judges one salesperson line and replies with JSON.
2. `src/judge.ts` checks the reply. Anything invalid counts as unsure.
3. The `route-line` workflow flags it, passes it, or asks a person.
4. Lunnoa's approval request keeps who decided and why.

What I got stuck on: [BLOCKERS.md](BLOCKERS.md)
