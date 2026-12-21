# Circuit architecture

Sepang is the only registered circuit. `src/circuits/sepang/` owns its track
geometry, pit lane, racing line, metadata and scenery entry points. The
registry is shared by the browser and server and does not load Three.js.

Both GP and Track Day race states carry a serializable `circuitId`. Their
servers validate the ID on room creation and settings changes, and send it in
lobby and race snapshots. GP timing, physics, collision handling, pit driving,
client prediction, HUD and audio use circuit data; Track Day shares the same
simulation and resolves the circuit for its renderer, map and audio.
Simulation instances are cached per circuit, without mutable global selection
that could mix rooms.

The GP renderer loads the circuit's scenery and assets and disposes GPU
resources before rebuilding on the same canvas. In-flight loads are serialized
and stale scenes are discarded. Track Day switches its scene separately, also
discarding stale loads and releasing the old stage. The existing venue code is
Sepang-specific and imported only through Sepang's scenery builders.

Leaderboard requests and responses carry a circuit ID. Internal board keys
namespace records by circuit and difficulty, including weekly records and the
browser's pending and best caches. The original unqualified keys, legacy API
requests, and old browser caches always belong to Sepang and remain readable
without rewriting the existing database. Server validation uses each circuit's
own minimum lap times. Admin and CLI listings identify the circuit.

Adding a registry entry alone does not make a circuit playable: it needs the
full track, pit, visual, sound and metadata contract and a scenery builder.
Some track and pit algorithms currently encode Sepang's geometry assumptions;
validate and adapt them for the chosen track. Solo and room menus show the
current circuit and enable selection when more than one is available; only
the host can change a room's circuit. A client/server
circuit data version handshake is not yet implemented. Test
full laps, pits, AI, start positions, audio, rendering, scene transitions,
online synchronization and reconnection before enabling another circuit.

The compatibility exports under `src/circuit/` remain for existing callers.
Registry, simulation, room protocol and leaderboard isolation have unit tests;
`tests/browser/circuit-scene-switch.mjs` exercises scene teardown and rebuild.
