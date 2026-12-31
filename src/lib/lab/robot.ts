/** What the learner's program told the robot, in order. */
export type RobotOrder = { do: 'move' | 'turn' | 'pen' | 'color'; by: number | boolean | string };
export type RobotSpot = { x: number; y: number; angle: number; color: string; line: { x1: number; y1: number; x2: number; y2: number; color: string } | null };

export const ROBOT_COLOR = '#2563eb';
const MOST = 1500;

/** Where the robot is after every order. It starts in the middle and faces right. */
export function robotPath(orders: RobotOrder[]): RobotSpot[] {
  let [x, y, angle, color, pen] = [0, 0, 0, ROBOT_COLOR, true] as [number, number, number, string, boolean];
  const spots: RobotSpot[] = [{ x, y, angle, color, line: null }];
  for (const order of orders.slice(0, MOST)) {
    let line: RobotSpot['line'] = null;
    if (order.do === 'move') {
      const turn = (angle * Math.PI) / 180, far = Number(order.by) || 0;
      const [nx, ny] = [x + far * Math.cos(turn), y + far * Math.sin(turn)].map((n) => Math.round(n * 100) / 100 + 0);
      if (pen) line = { x1: x, y1: y, x2: nx, y2: ny, color };
      x = nx; y = ny;
    } else if (order.do === 'turn') angle += Number(order.by) || 0;
    else if (order.do === 'pen') pen = order.by === true;
    else color = String(order.by);
    spots.push({ x, y, angle, color, line });
  }
  return spots;
}

/** The part of the floor to show, so a long drive never leaves the picture. */
export function robotFloor(spots: RobotSpot[]): { x: number; y: number; size: number } {
  const xs = spots.map((spot) => spot.x), ys = spots.map((spot) => spot.y);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const size = Math.max(260, right - left, bottom - top) + 90;
  return { x: (left + right - size) / 2, y: (top + bottom - size) / 2, size };
}
