"use client";

import { useState } from "react";
import type React from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  SparklesIcon,
  UserGroupIcon,
  ArchiveBoxIcon,
  RocketLaunchIcon,
  CommandLineIcon,
} from "@/lib/icons";
import dynamic from "next/dynamic";

// Dynamically import from sibling component files (not page.tsx) to satisfy
// Next.js 15's rule that page files may only contain recognised export fields.
const SocialHub = dynamic(
  () =>
    import("../engage/CommunityPage").then((m) => ({
      default: m.CommunityPage,
    })),
  {
    loading: () => (
      <div className="p-12 text-center animate-pulse text-muted-foreground uppercase font-black tracking-widest">
        Loading Social Community...
      </div>
    ),
  }
);
const ResourceVault = dynamic(
  () => import("../vault/VaultPage").then((m) => ({ default: m.VaultPage })),
  {
    loading: () => (
      <div className="p-12 text-center animate-pulse text-muted-foreground uppercase font-black tracking-widest">
        Loading Code Vault...
      </div>
    ),
  }
);
const SkillQuests = dynamic(
  () =>
    import("../missions/MissionsPage").then((m) => ({
      default: m.MissionsPage,
    })),
  {
    loading: () => (
      <div className="p-12 text-center animate-pulse text-muted-foreground uppercase font-black tracking-widest">
        Loading Skill Quests...
      </div>
    ),
  }
);
const MasteryProtocol = dynamic(
  () =>
    import("../protocol/ProtocolPage").then((m) => ({
      default: m.ProtocolPage,
    })),
  {
    loading: () => (
      <div className="p-12 text-center animate-pulse text-muted-foreground uppercase font-black tracking-widest">
        Loading Mastery Protocol...
      </div>
    ),
  }
);

type TabId = "social" | "vault" | "quests" | "protocol";

interface TabConfig {
  id: TabId;
  name: string;
  description: string;
  bannerDescription: string;
  icon: React.FC<{ className?: string }>;
  color: string;
}

const TABS: TabConfig[] = [
  {
    id: "social",
    name: "Social Hub",
    description: "Connect with peers and share innovations",
    bannerDescription:
      "Post updates, react to peer builds, and give feedback in the community feed. Collaborate on projects, celebrate wins, and grow together as a coding community.",
    icon: UserGroupIcon,
    color: "text-primary",
  },
  {
    id: "vault",
    name: "Code Vault",
    description: "Secure personal library for code snippets",
    bannerDescription:
      "Save, tag, and search your go-to code snippets, templates, and references. Your private library stays organised and instantly accessible — no more hunting through old projects.",
    icon: ArchiveBoxIcon,
    color: "text-primary",
  },
  {
    id: "quests",
    name: "Skill Quests",
    description: "Gamified challenges to level up skills",
    bannerDescription:
      "Take on coding missions that earn XP, unlock badges, and build streaks. Each quest targets a real skill — from loops to APIs — so every challenge moves you forward.",
    icon: RocketLaunchIcon,
    color: "text-emerald-600 dark:text-emerald-400",
  },
  {
    id: "protocol",
    name: "Mastery Protocol",
    description: "Guided step-by-step path to programming mastery",
    bannerDescription:
      "Follow a structured track from fundamentals to advanced concepts. Complete milestones, earn certifications, and build the disciplined habits that separate great developers from the rest.",
    icon: CommandLineIcon,
    color: "text-primary",
  },
];

// Aesthetic map to bypass dynamic Tailwind utility restrictions
const TAB_AESTHETICS = {
  social: {
    bg20: "bg-orange-600/20",
    bg10: "bg-orange-600/10",
    bg5: "bg-orange-600/5",
    border30: "border-orange-600/30",
    border500: "border-orange-500",
    bgFull: "bg-orange-600",
    textGradient: "from-primary to-amber-500",
  },
  vault: {
    bg20: "bg-violet-600/20",
    bg10: "bg-violet-600/10",
    bg5: "bg-violet-600/5",
    border30: "border-violet-600/30",
    border500: "border-violet-500",
    bgFull: "bg-violet-600",
    textGradient: "from-primary to-purple-500",
  },
  quests: {
    bg20: "bg-emerald-600/20",
    bg10: "bg-emerald-600/10",
    bg5: "bg-emerald-600/5",
    border30: "border-emerald-600/30",
    border500: "border-emerald-500",
    bgFull: "bg-emerald-600",
    textGradient: "from-emerald-600 to-teal-500",
  },
  protocol: {
    bg20: "bg-blue-600/20",
    bg10: "bg-blue-600/10",
    bg5: "bg-blue-600/5",
    border30: "border-blue-600/30",
    border500: "border-blue-500",
    bgFull: "bg-blue-600",
    textGradient: "from-primary to-indigo-500",
  },
};

export default function ActivityHubPage() {
  const [activeTab, setActiveTab] = useState<TabId>("social");

  const currentTab = TABS.find((t) => t.id === activeTab)!;
  const currentAesthetic = TAB_AESTHETICS[activeTab];

  return (
    <div className="min-h-screen bg-background text-foreground mobile-page-root">
      <div className="mx-auto max-w-7xl space-y-5 px-4 py-5 sm:px-6 lg:px-8">
        {/* Compact Header + Tab Switcher */}
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Practice &amp; Community
            </p>
            <h1 className="mt-1 text-2xl font-black tracking-tight text-foreground sm:text-3xl">
              {currentTab.name}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {currentTab.description}
            </p>
          </div>

          {/* Segmented Tab Bar (works cleanly on both mobile & desktop) */}
          <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
            {TABS.map((tab) => {
              const isSelected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  aria-current={isSelected ? "page" : undefined}
                  className={`inline-flex min-h-11 shrink-0 touch-manipulation items-center gap-2 rounded-xl border px-4 text-sm font-semibold transition-colors ${
                    isSelected
                      ? "border-primary bg-primary text-primary-foreground shadow-sm"
                      : "border-border bg-card text-foreground hover:bg-muted"
                  }`}
                >
                  <tab.icon className="h-4 w-4 shrink-0" />
                  <span>{tab.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Dynamic Content Render */}
        <div className="min-h-[600px]">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
              className="h-full"
            >
              {activeTab === "social" && <SocialHub isEmbedded={true} />}
              {activeTab === "vault" && <ResourceVault isEmbedded={true} />}
              {activeTab === "quests" && <SkillQuests isEmbedded={true} />}
              {activeTab === "protocol" && (
                <MasteryProtocol isEmbedded={true} />
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>

      <style jsx global>{`
        .scrollbar-hide::-webkit-scrollbar {
          display: none;
        }
        .scrollbar-hide {
          -ms-overflow-style: none;
          scrollbar-width: none;
        }
      `}</style>
    </div>
  );
}
