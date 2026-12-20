function decide(view) {
  const [x, y] = view.self[0];
  const [nx, ny] = view.self[1];
  if (x !== nx) return x > nx ? "right" : "left";
  return y > ny ? "down" : "up";
}
