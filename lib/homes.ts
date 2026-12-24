import type { AppData } from "./types";
export function selectHome(data: AppData, homeId: string): AppData {
  const homes = data.homes.filter(home => home.id === homeId);
  const products = data.products.filter(product => product.homeId === homeId);
  const ids = new Set(products.map(product => product.id));
  return { homes, products, tasks: data.tasks.filter(task => ids.has(task.productId)), history: data.history.filter(history => ids.has(history.productId)) };
}

// A reload may reorder the homes or remove the one being edited. Never
// reassign a still-open form to whichever home now sorts first.
export function reconcileHome(previous: AppData, next: AppData, selected: string,
  productId: string | null, taskId: string | null) {
  const before = previous.homes.find(h => h.id === selected) ?? previous.homes[0];
  const retained = next.homes.find(h => h.id === before.id);
  const home = retained ?? next.homes[0];
  const lostHome = !retained || before.role !== retained.role;
  const lostProduct = productId !== null &&
    !next.products.some(p => p.id === productId && p.homeId === before.id);
  const lostTask = taskId !== null &&
    !next.tasks.some(t => t.id === taskId && t.productId === productId);
  return { id: home?.id, lostHome, close: lostHome || lostProduct || lostTask };
}
