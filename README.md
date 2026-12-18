# GenArt — Pixel Artist

## What it is

An autonomous pixel artist that runs in your browser. Given a prompt, Claude (through a small local helper using your Claude Code login) decides what to paint and issues painting operations, which a CPU pixel engine in a Web Worker executes live on a canvas. Each piece keeps a journal, and the artist builds up memory and techniques across pieces.

## Requirements

- Node >= 20
- Claude Code installed and logged in

## Run

```
npm install
npm run studio
```

## Test

```
npm test
```
