import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api, type Category, type User } from "./api";
import { useAiKey } from "./aiKey";

type Ctx = {
  user: User | null;
  ready: boolean;
  categories: Category[];
  claude: boolean;
  serverKey: boolean;
  setUser: (u: User | null) => void;
  colorOf: (category: string) => string;
};

const AppContext = createContext<Ctx>(null!);
export const useApp = () => useContext(AppContext);

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const [serverKey, setServerKey] = useState(false);
  const claude = Boolean(useAiKey()) || serverKey;

  useEffect(() => {
    api.me().then(setUser).catch(() => setUser(null)).finally(() => setReady(true));
  }, []);
  useEffect(() => {
    if (!user) return;
    api.meta().then((m) => {
      setCategories(m.categories);
      setServerKey(m.serverKey);
    });
  }, [user]);

  const colorOf = (c: string) => categories.find((x) => x.name === c)?.color ?? "#ced4da";
  return <AppContext.Provider value={{ user, ready, categories, claude, serverKey, setUser, colorOf }}>{children}</AppContext.Provider>;
}
