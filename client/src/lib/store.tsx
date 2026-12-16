import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api, type Category, type User } from "./api";

type Ctx = {
  user: User | null;
  ready: boolean;
  categories: Category[];
  claude: boolean;
  setUser: (u: User | null) => void;
  colorOf: (category: string) => string;
};

const AppContext = createContext<Ctx>(null!);
export const useApp = () => useContext(AppContext);

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const [claude, setClaude] = useState(false);

  useEffect(() => {
    api.me().then(setUser).catch(() => setUser(null)).finally(() => setReady(true));
  }, []);
  useEffect(() => {
    if (!user) return;
    api.meta().then((m) => {
      setCategories(m.categories);
      setClaude(m.claude);
    });
  }, [user]);

  const colorOf = (c: string) => categories.find((x) => x.name === c)?.color ?? "#ced4da";
  return <AppContext.Provider value={{ user, ready, categories, claude, setUser, colorOf }}>{children}</AppContext.Provider>;
}
