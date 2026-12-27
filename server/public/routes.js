// Route calculation (pure functions). Every route follows horizontal or vertical segments only and never crosses a desk or recliner.
const seatPos = (d) => ({ x: d.x + 11, y: d.y + 34 });
const restPos = (d) => ({ x: d.x + 68, y: d.y + 36 });
// Employees walk along the corridor by the wall, down the empty gap beside their own desk, and, to reach the recliner, along the lane below the desk row.
const laneY = (d) => d.y + CELL_H - 4;
// The gap to the left of the desk leads to the seat. Between two columns it is the middle of the empty floor; the first column keeps close to its desk.
const sideX = (d) => d.x - GUTTER / 2 - (d.col > 0 ? Math.floor(L.gx / 2) : 0);
// The gap nearest to the recliner is the one to the right of the desk, which is also on the side of the door.
// The last column only has one if there is room for a body between the recliner and the edge of the room; otherwise the left gap is used.
function reclinerX(d) {
  if (d.col < L.cols - 1) return sideX(deskPos(d.row * L.cols + d.col + 1));
  return L.gx >= 8 ? d.x + 81 + Math.floor((L.gx + MARGIN - 1) / 2) : sideX(d);
}
const doorPos = () => ({ x: L.doorX, y: WALL_H - 2 });
const isRestSide = (d, p) => p.x > d.x + 40;

// The route to the seat or the recliner from any point of the paths around the desk: a gap, the lower lane, or the last leg to the seat or the recliner.
function routeTo(d, p, dest) {
  const lane = laneY(d), sx = sideX(d), s = seatPos(d), r = restPos(d), same = (a, b) => Math.abs(a - b) < 0.01;
  const onLane = same(p.y, lane), atSeatLeg = !onLane && !same(p.x, sx) && !isRestSide(d, p);
  const pts = [];
  if (dest === 'seat') {
    if (atSeatLeg) return [s];
    if (!same(p.x, sx)) { if (!onLane) pts.push({ x: p.x, y: lane }); pts.push({ x: sx, y: lane }); }
    if (!same(p.x, sx) || !same(p.y, s.y)) pts.push({ x: sx, y: s.y });
    return pts.concat([s]);
  }
  if (!same(p.x, r.x)) {
    if (atSeatLeg) pts.push({ x: sx, y: p.y });
    if (!onLane) pts.push({ x: atSeatLeg ? sx : p.x, y: lane });
    pts.push({ x: r.x, y: lane });
  }
  return pts.concat([r]);
}

// The first part of the entry route: along the corridor to the gap nearest to the destination, then down that gap.
// At its end (the decide point) the current status decides whether to go to the seat or the recliner.
const destOf = (e) => (e.data && e.data.status === 'idle' ? 'rest' : 'seat');
function entryPath(e) {
  const d = deskPos(e.desk), rest = destOf(e) === 'rest', x = rest ? reclinerX(d) : sideX(d);
  return [{ x: L.doorX, y: L.corrY }, { x, y: L.corrY }, { x, y: rest ? laneY(d) : seatPos(d).y, decide: true }];
}
function entryTail(e) {
  e.dest = destOf(e);
  return routeTo(deskPos(e.desk), e, e.dest);
}
// When the status changes after the decide point, head straight to the new destination from the current position instead of walking to the old one and back.
function replanEntry(e) { e.path = entryTail(e); }

// The route home from the seat, the recliner, or the end of an unfinished walk to one of them (p): up the nearest gap and along the corridor to the door.
function exitRoute(d, p) {
  const lane = laneY(d), rest = isRestSide(d, p), x = rest ? reclinerX(d) : sideX(d);
  const start = rest ? [{ x: p.x, y: lane }, { x, y: lane }] : [{ x, y: seatPos(d).y }];
  return start.concat([{ x, y: L.corrY }, { x: L.doorX, y: L.corrY }, doorPos()]);
}
