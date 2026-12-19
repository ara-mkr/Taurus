import { useEffect, useSyncExternalStore } from 'react';
import { api, type TodoItem } from './api';

// The to-do list lives on the Mac (December 19, 2026): the morning brief and Taurus add to it, and every screen that
// shows it reads the same list. One copy here, refreshed when the window comes back and every minute.
let list: TodoItem[] = [];
let loaded = false;
const listeners = new Set<() => void>();
const set = (next: TodoItem[]) => { list = next; loaded = true; for (const l of listeners) l(); };
export const refreshTodos = () => api.todos().then(r => set(r.todos)).catch(() => undefined);
export const addTodo = (text: string) => api.addTodo(text).then(r => set(r.todos));
export const toggleTodo = (id: string, done: boolean) => { set(list.map(t => t.id === id ? { ...t, done } : t)); return api.setTodo(id, done).then(r => set(r.todos)).catch(() => refreshTodos()); };
export const removeTodo = (id: string) => { set(list.filter(t => t.id !== id)); return api.removeTodo(id).then(r => set(r.todos)).catch(() => refreshTodos()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => listeners.delete(l); };

export function useTodos(): { todos: TodoItem[]; loaded: boolean } {
  const todos = useSyncExternalStore(subscribe, () => list, () => list);
  useEffect(() => {
    if (!loaded) void refreshTodos();
    const again = () => void refreshTodos();
    window.addEventListener('focus', again);
    const t = setInterval(again, 60_000);
    return () => { window.removeEventListener('focus', again); clearInterval(t); };
  }, []);
  return { todos, loaded };
}
export const currentTodos = () => list;
// The Mac changed the list (the brief, Taurus, another screen): take its copy.
if (typeof window !== 'undefined') window.addEventListener('taurus:todos', e => { const open = (e as CustomEvent<TodoItem[]>).detail; if (Array.isArray(open)) void refreshTodos(); });
