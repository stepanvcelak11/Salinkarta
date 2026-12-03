import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildGraph, route } from "../src/lib/sim/trackGraph";
import { SIM_VEHICLES, TramSim } from "../src/lib/sim/tramSim";

const pairs = JSON.parse(readFileSync(path.join(__dirname, "..", "data", "line-geometry.json"), "utf8")).pairs;
const g = buildGraph(pairs);

/** projede úsek: rozjezd, jízda do zastávky, zastavení u označníku (jednoduchý „řidič“) */
function drive(sim: TramSim, seconds: number) {
  for (let i = 0; i < seconds * 20; i++) {
    const snap = sim.snapshot();
    const stopD = snap.stopDone && (snap.nextStop?.dist ?? 0) < 20 ? 999 : snap.nextStop?.dist ?? 999;
    const lim = Math.min(snap.limit, snap.ahead ? snap.ahead.limit + 0.5 : 99);
    // brzdi tak, aby čelo zastavilo u označníku
    const brakeNeed = (sim.v * sim.v) / (2 * Math.max(0.5, stopD - 1));
    if (snap.doors) {
      if (sim.v < 0.05 && i % 200 === 199) sim.toggleDoors();
    } else if (stopD < 4) sim.setLever(-1);
    else if (brakeNeed > 0.6 || sim.v > lim) sim.setLever(-Math.min(1, brakeNeed / 1.5 + 0.05));
    else sim.setLever(brakeNeed > 0.4 ? 0 : sim.v < lim - 1 ? 1 : 0);
    if (!snap.doors && sim.v < 0.05 && stopD < 3 && snap.atStop !== null && !snap.stopDone) sim.toggleDoors();
    sim.step(0.05, []);
  }
}

describe("simulátor šaliny", () => {
  it("graf kolejí má výhybky a cesty", () => {
    expect(g.nodes.size).toBeGreaterThan(250);
    const forks = [...g.nodes.values()].filter((n) => n.branches.length > 1);
    expect(forks.length).toBeGreaterThan(30);
    for (const n of forks) expect(n.decide).toBeLessThan(Infinity);
    const keys = [...g.nodes.keys()];
    expect(route(g, keys[0], keys[40])).not.toBeNull();
  });

  it("jede, staví v zastávkách a sbírá body", () => {
    const start = [...g.nodes.values()].find((n) => n.out.length === 1 && n.in.length)!;
    const sim = new TramSim(g, start.key, SIM_VEHICLES[0]);
    sim.toggleDoors(); // zavřít dveře ve výchozí zastávce
    drive(sim, 240);
    const snap = sim.snapshot();
    if (process.env.SIMDBG) console.log(sim.events.map((e) => `${e.at.toFixed(0)} ${e.text} ${e.points}`).join("\n"), snap);
    expect(snap.km).toBeGreaterThan(0.5);
    expect(snap.served).toBeGreaterThan(0);
    expect(snap.status).not.toBe("derailed");
  });

  it("s otevřenými dveřmi se nerozjede", () => {
    const start = [...g.nodes.values()].find((n) => n.out.length)!;
    const sim = new TramSim(g, start.key, SIM_VEHICLES[2]);
    sim.setLever(1);
    for (let i = 0; i < 40; i++) sim.step(0.05, []);
    expect(sim.v).toBe(0);
  });

  it("zvolená větev na výhybce se opravdu projede", () => {
    const fork = [...g.nodes.values()].find((n) => n.branches.length === 2 && n.in.length)!;
    const target = fork.branches[1].edge;
    const sim = new TramSim(g, fork.key, SIM_VEHICLES[0]);
    sim.choose(fork.key, target.id);
    expect(sim.edge.id).toBe(target.id);
    const f = sim.frame("AŠ");
    expect(f.track!.cum.length).toBeGreaterThan(2);
  });
});
