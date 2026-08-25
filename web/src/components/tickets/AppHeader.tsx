"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { Search, ChevronDown, Plus, Inbox, Building2, Lightbulb } from "lucide-react";
import {
  FileQuestion,
  ClipboardList,
  RefreshCw,
  ShieldAlert,
  Wrench,
  FileCheck,
  Hammer,
} from "lucide-react";
import { useTicketStore } from "@/store/ticket-store";
import { clearStoredUser } from "@/lib/current-user";
import { searchProjects, searchTickets } from "@/lib/tickets-api";
import type { ApiProject, ApiTicketSearchResult } from "@/lib/tickets-api";
import { searchKnowledgeArticles } from "@/lib/knowledge-api";
import type { ApiKnowledgeArticle } from "@/lib/knowledge-api";
import type { TicketTypeCode } from "@/types/ticket";
import { Avatar } from "./Avatar";
import { HelpMenu } from "./HelpMenu";
import { NotificationsMenu } from "./NotificationsMenu";

const SEARCH_DEBOUNCE_MS = 300;
const MIN_SEARCH_LENGTH = 2;

type GlobalSearchResults = {
  tickets: ApiTicketSearchResult[];
  projects: ApiProject[];
  articles: ApiKnowledgeArticle[];
};

const CREATE_OPTION_ICONS: Record<TicketTypeCode, React.ElementType> = {
  RFI: FileQuestion,
  PUNCH: ClipboardList,
  CHANGE_ORDER: RefreshCw,
  SAFETY: ShieldAlert,
  MAINTENANCE: Wrench,
  SUBMITTAL: FileCheck,
  FIELD_ISSUE: Hammer,
};

export function AppHeader() {
  const router = useRouter();
  const currentUser = useTicketStore((state) => state.currentUser);
  const types = useTicketStore((state) => state.types);
  const openCreateTicketPanel = useTicketStore(
    (state) => state.openCreateTicketPanel,
  );
  const setActiveTicketId = useTicketStore((state) => state.setActiveTicketId);
  const [isCreateMenuOpen, setCreateMenuOpen] = useState(false);
  const [isUserMenuOpen, setUserMenuOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState("");
  const [isSearchOpen, setSearchOpen] = useState(false);
  const [isSearching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<GlobalSearchResults | null>(null);
  const [mounted, setMounted] = useState(false);
  const createRef = useRef<HTMLDivElement>(null);
  const userRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);
  const searchRequestId = useRef(0);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMounted(true);
  }, []);

  useEffect(() => {
    const query = globalSearch.trim();
    if (query.length < MIN_SEARCH_LENGTH) {
      return;
    }

    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSearching(true);
    const requestId = ++searchRequestId.current;
    const timeout = setTimeout(async () => {
      try {
        const [tickets, projects, articles] = await Promise.all([
          searchTickets(query),
          searchProjects(query),
          searchKnowledgeArticles(query),
        ]);
        if (searchRequestId.current === requestId) {
          setSearchResults({ tickets, projects, articles });
        }
      } catch {
        if (searchRequestId.current === requestId) {
          setSearchResults({ tickets: [], projects: [], articles: [] });
        }
      } finally {
        if (searchRequestId.current === requestId) {
          setSearching(false);
        }
      }
    }, SEARCH_DEBOUNCE_MS);

    return () => clearTimeout(timeout);
  }, [globalSearch]);

  function closeGlobalSearch() {
    setSearchOpen(false);
    setGlobalSearch("");
    setSearchResults(null);
  }

  function handleOpenTicketResult(ticket: ApiTicketSearchResult) {
    closeGlobalSearch();
    router.push("/helpdesk");
    setActiveTicketId(ticket.id);
  }

  function handleOpenProjectResult(project: ApiProject) {
    closeGlobalSearch();
    router.push(`/projects/${project.id}`);
  }

  function handleOpenArticleResult(article: ApiKnowledgeArticle) {
    closeGlobalSearch();
    router.push(`/knowledge?articleId=${article.id}`);
  }

  function handleLogout() {
    localStorage.removeItem("site-ticket-token");
    clearStoredUser();
    useTicketStore.getState().resetSession(null);
    setUserMenuOpen(false);
    router.push("/login");
  }

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        createRef.current &&
        !createRef.current.contains(event.target as Node)
      ) {
        setCreateMenuOpen(false);
      }
      if (userRef.current && !userRef.current.contains(event.target as Node)) {
        setUserMenuOpen(false);
      }
      if (searchRef.current && !searchRef.current.contains(event.target as Node)) {
        setSearchOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const displayUser = mounted ? currentUser : null;
  const isAdmin = displayUser?.roleCode === "admin";

  return (
    <header className="relative z-30 flex h-16 shrink-0 items-center gap-3  bg-nav-bg pr-4 text-white">
      <Link
        href="/helpdesk"
        title="Retour à l'accueil"
        className="flex shrink-0 items-center gap-2.5 pl-2 transition-opacity hover:opacity-90"
      >
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/95 p-1.5 shadow-[0_4px_12px_rgba(0,0,0,0.15)]">
          <Image
            src="/logo/logo-icon.png"
            alt="SiteTicket"
            width={36}
            height={36}
            className="h-full w-full object-contain"
            priority
          />
        </div>
        <span className="shrink-0 text-sm font-semibold tracking-[0.08em] text-white/95">
          SiteTicket
        </span>
      </Link>

      <div className="flex flex-1 justify-center px-4">
        <div className="relative w-full max-w-2xl" ref={searchRef}>
          <div className="flex items-center gap-3 rounded-md bg-white/12 px-4 py-2.5 text-base text-slate-100 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.16)] backdrop-blur-sm transition-all duration-200 focus-within:bg-white/18 focus-within:shadow-[inset_0_0_0_1px_rgba(255,255,255,0.28)]">
            <Search size={18} className="text-white/80" />
            <input
              value={globalSearch}
              onChange={(event) => {
                setGlobalSearch(event.target.value);
                setSearchOpen(true);
              }}
              onFocus={() => setSearchOpen(true)}
              placeholder="Rechercher dans SiteTicket..."
              className="w-full bg-transparent text-base text-white placeholder:text-white/65 focus:outline-none"
            />
          </div>

          {isSearchOpen && globalSearch.trim().length >= MIN_SEARCH_LENGTH ? (
            <div className="absolute left-0 right-0 top-full z-20 mt-2 max-h-[70vh] overflow-y-auto rounded-xl border border-slate-200 bg-white py-1.5 text-gray-700 shadow-[0_18px_36px_rgba(15,23,42,0.16)]">
              {isSearching ? (
                <div className="flex items-center gap-2 px-4 py-6 text-sm text-gray-400">
                  <RefreshCw size={15} className="animate-spin" />
                  Recherche en cours...
                </div>
              ) : !searchResults ||
                (searchResults.tickets.length === 0 &&
                  searchResults.projects.length === 0 &&
                  searchResults.articles.length === 0) ? (
                <div className="px-4 py-6 text-center text-sm text-gray-400">
                  Aucun résultat pour « {globalSearch.trim()} ».
                </div>
              ) : (
                <>
                  {searchResults.tickets.length > 0 ? (
                    <div className="pb-1">
                      <p className="flex items-center gap-1.5 px-3.5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                        <Inbox size={12} /> Tickets
                      </p>
                      {searchResults.tickets.map((ticket) => (
                        <button
                          key={ticket.id}
                          type="button"
                          onClick={() => handleOpenTicketResult(ticket)}
                          className="flex w-full flex-col items-start gap-0.5 px-3.5 py-2 text-left text-sm hover:bg-blue-50"
                        >
                          <span className="font-medium text-gray-800">
                            {ticket.ticket_number} · {ticket.title}
                          </span>
                          <span className="text-xs text-gray-400">
                            {ticket.project.name} · {ticket.status.name}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : null}

                  {searchResults.projects.length > 0 ? (
                    <div className="border-t border-gray-100 pb-1">
                      <p className="flex items-center gap-1.5 px-3.5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                        <Building2 size={12} /> Chantiers
                      </p>
                      {searchResults.projects.map((project) => (
                        <button
                          key={project.id}
                          type="button"
                          onClick={() => handleOpenProjectResult(project)}
                          className="flex w-full flex-col items-start gap-0.5 px-3.5 py-2 text-left text-sm hover:bg-blue-50"
                        >
                          <span className="font-medium text-gray-800">{project.name}</span>
                          <span className="text-xs text-gray-400">{project.code}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}

                  {searchResults.articles.length > 0 ? (
                    <div className="border-t border-gray-100 pb-1">
                      <p className="flex items-center gap-1.5 px-3.5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                        <Lightbulb size={12} /> Articles
                      </p>
                      {searchResults.articles.map((article) => (
                        <button
                          key={article.id}
                          type="button"
                          onClick={() => handleOpenArticleResult(article)}
                          className="flex w-full flex-col items-start gap-0.5 px-3.5 py-2 text-left text-sm hover:bg-blue-50"
                        >
                          <span className="font-medium text-gray-800">{article.title}</span>
                          <span className="text-xs text-gray-400">{article.category.name}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </>
              )}
            </div>
          ) : null}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <div className="relative" ref={createRef}>
          <button
            type="button"
            onClick={() => setCreateMenuOpen((value) => !value)}
            className="flex items-center gap-1.5 rounded-xl bg-white/14 py-2 pl-3 pr-2.5 text-sm font-semibold text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.2)] transition-all duration-200 hover:bg-white/22"
          >
            <Plus size={15} />
            Créer
            <ChevronDown
              size={14}
              className={`transition-transform duration-150 ${isCreateMenuOpen ? "rotate-180" : ""}`}
            />
          </button>
          {isCreateMenuOpen ? (
            <div className="absolute right-0 top-full z-20 mt-2 w-64 overflow-hidden rounded-xl border border-slate-200 bg-white py-1.5 text-gray-700 shadow-[0_18px_36px_rgba(15,23,42,0.16)]">
              <p className="px-3.5 pb-2 pt-2.5 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                Type de ticket
              </p>
              <div className="border-t border-gray-100" />
              <div className="pt-1">
                {types.map((type) => {
                  const Icon = CREATE_OPTION_ICONS[type.code] ?? FileQuestion;
                  return (
                    <button
                      key={type.id}
                      type="button"
                      onClick={() => {
                        setCreateMenuOpen(false);
                        openCreateTicketPanel(type.id);
                      }}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-sm text-gray-700 transition-colors hover:bg-blue-50 hover:text-blue-700"
                    >
                      <Icon size={16} className="shrink-0 text-gray-400" />
                      {type.name}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>

        <HelpMenu />

        <NotificationsMenu />

        <div className="relative" ref={userRef}>
          <button
            type="button"
            onClick={() => setUserMenuOpen((value) => !value)}
            title={displayUser?.name ?? undefined}
            className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-full shadow-[0_6px_14px_rgba(2,6,23,0.35)]"
          >
            <Avatar initials={displayUser?.initials ?? "?"} avatarUrl={displayUser?.avatarUrl} size="lg" />
          </button>
          {isUserMenuOpen ? (
            <div className="absolute right-0 top-full z-20 mt-2 w-52 rounded-xl border border-slate-200 bg-white py-1.5 text-gray-700 shadow-[0_18px_36px_rgba(15,23,42,0.16)]">
              <p className="border-b border-gray-100 px-3.5 py-2.5 text-xs text-gray-400">
                {displayUser?.name} · {displayUser?.roleName}
              </p>
              <button
                type="button"
                onClick={() => {
                  setUserMenuOpen(false);
                  router.push("/profile");
                }}
                className="block w-full px-3.5 py-2 text-left text-xs font-medium hover:bg-slate-50"
              >
                Profil
              </button>
              {isAdmin ? (
                <>
                  <p className="border-t border-gray-100 px-3.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-gray-400">
                    Paramètres
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setUserMenuOpen(false);
                      router.push("/settings/users");
                    }}
                    className="block w-full px-3.5 py-2 text-left text-xs font-medium hover:bg-slate-50"
                  >
                    Utilisateurs
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setUserMenuOpen(false);
                      router.push("/settings/projects");
                    }}
                    className="block w-full px-3.5 py-2 text-left text-xs font-medium hover:bg-slate-50"
                  >
                    Chantiers
                  </button>
                </>
              ) : null}
              <button
                type="button"
                onClick={handleLogout}
                className="block w-full px-3.5 py-2 text-left text-xs font-medium hover:bg-slate-50"
              >
                Déconnexion
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}
