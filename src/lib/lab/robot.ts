/** What the learner's program told the robot, in order. A turtle in Python gives the same orders. */
export type RobotOrder = { do: 'move' | 'turn' | 'pen' | 'color' | 'width' | 'dot' | 'say' | 'go' | 'face'; by: number | boolean | string | number[] };
type Line = { x1: number; y1: number; x2: number; y2: number; color: string; width?: number };
export type RobotSpot = { x: number; y: number; angle: number; color: string; line: Line | null; say?: string };

export const ROBOT_COLOR = '#2563eb';
const MOST = 1500;

/** Where the robot is after every order. It starts in the middle and faces right. */
export function robotPath(orders: RobotOrder[]): RobotSpot[] {
  let [x, y, angle, color, pen, width, say] = [0, 0, 0, ROBOT_COLOR, true, undefined, undefined] as [number, number, number, string, boolean, number | undefined, string | undefined];
  const spots: RobotSpot[] = [{ x, y, angle, color, line: null }];
  for (const order of orders.slice(0, MOST)) {
    let line: RobotSpot['line'] = null;
    if (order.do === 'move' || order.do === 'go') {
      const turn = (angle * Math.PI) / 180, far = Number(order.by) || 0;
      const to = order.do === 'go' ? (order.by as number[]).map(Number) : [x + far * Math.cos(turn), y + far * Math.sin(turn)];
      const [nx, ny] = to.map((n) => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100 + 0);
      if (pen) line = { x1: x, y1: y, x2: nx, y2: ny, color, ...(width && { width }) };
      x = nx; y = ny;
    } else if (order.do === 'turn') angle += Number(order.by) || 0;
    else if (order.do === 'face') { const way = Number(order.by) || 0; angle += ((((way - angle) % 360) + 540) % 360) - 180; }
    else if (order.do === 'pen') pen = order.by === true;
    else if (order.do === 'width') width = Math.max(1, Math.min(60, Number(order.by) || 1));
    else if (order.do === 'dot') line = { x1: x, y1: y, x2: x, y2: y, color, width: Math.max(2, Math.min(200, Number(order.by) || 8)) };
    else if (order.do === 'say') say = String(order.by) || undefined;
    else color = String(order.by);
    spots.push({ x, y, angle, color, line, ...(say && { say }) });
  }
  return spots;
}

/** The part of the floor to show, so a long drive never leaves the picture. */
export function robotFloor(spots: RobotSpot[], goals: ReadonlyArray<readonly [number, number]> = []): { x: number; y: number; size: number } {
  const xs = [...spots.map((spot) => spot.x), ...goals.map((one) => one[0])], ys = [...spots.map((spot) => spot.y), ...goals.map((one) => one[1])];
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const size = Math.max(260, right - left, bottom - top) + 90;
  return { x: (left + right - size) / 2, y: (top + bottom - size) / 2, size };
}

/** Which stars the robot has driven over after so many orders. */
export function starsReached(spots: RobotSpot[], goals: ReadonlyArray<readonly [number, number]>, upTo = spots.length - 1): boolean[] {
  return goals.map(([gx, gy]) => spots.slice(0, upTo + 1).some((spot, i) => {
    const from = spots[Math.max(0, i - 1)], [dx, dy] = [spot.x - from.x, spot.y - from.y], long = dx * dx + dy * dy;
    const part = long ? Math.max(0, Math.min(1, ((gx - from.x) * dx + (gy - from.y) * dy) / long)) : 0;
    return Math.hypot(from.x + part * dx - gx, from.y + part * dy - gy) <= 14;
  }));
}
