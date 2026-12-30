'use client';

import { useState } from 'react';
import {
  BuildingOfficeIcon, ClipboardDocumentListIcon, BanknotesIcon,
  ArrowPathIcon,
} from '@/lib/icons';
import Link from 'next/link';
import { DonutChart, SparkCard, CHART_COLORS } from '@/components/charts';
import TeacherQuickMaterialsCard from '@/components/dashboard/TeacherQuickMaterialsCard';

interface DashStats { label: string; value: string | number; icon: any; gradient: string }
interface Activity { id: string; title: string; desc: string; time: string; icon: any; color: string }
interface QuickAction { name: string; href: string; icon: any; desc: string }
interface SchoolPayment {
  id: string; invoice_number: string; amount: number; currency: string;
  status: string; due_date: string; created_at: string;
  schools: { name: string } | null;
}

interface AdminAttention {
  pendingPayments: number;
  pendingStudents: number;
  pendingSchools: number;
  pendingTeachers: number;
  openHelpCases: number;
  newFeedback: number;
}

interface AdminDashboardProps {
  profile: { full_name: string | null; email: string };
  stats: DashStats[];
  partnerSchoolStats?: any[];
  attention?: AdminAttention | null;
  activities: Activity[];
  schoolPayments: SchoolPayment[];
  quickActions: QuickAction[];
  dataLoading: boolean;
  onRefresh: () => void;
}

export default function AdminDashboard({ profile, stats, partnerSchoolStats = [], attention = null, activities, schoolPayments, quickActions, dataLoading, onRefresh }: AdminDashboardProps) {
  const [showTracks, setShowTracks] = useState(false);

  const overdueInvoices = schoolPayments.filter((inv) => inv.status === 'overdue').length;
  const attentionItems = [
    {
      key: 'payments',
      label: 'Payments awaiting verification',
      detail: 'Bank transfers & payment proofs to confirm',
      count: (attention?.pendingPayments || 0) + overdueInvoices,
      href: '/dashboard/finance?workspace=payments',
      tone: 'rose' as const,
    },
    {
      key: 'approvals',
      label: 'Student & school onboarding approvals',
      detail: [
        attention?.pendingStudents ? `${attention.pendingStudents} student${attention.pendingStudents === 1 ? '' : 's'}` : '',
        attention?.pendingSchools ? `${attention.pendingSchools} school${attention.pendingSchools === 1 ? '' : 's'}` : '',
      ].filter(Boolean).join(' · ') || 'New registrations waiting for approval',
      count: (attention?.pendingStudents || 0) + (attention?.pendingSchools || 0),
      href: '/dashboard/approvals',
      tone: 'amber' as const,
    },
    {
      key: 'teachers',
      label: 'Teachers pending onboarding / activation',
      detail: 'Inactive teacher accounts waiting for review',
      count: attention?.pendingTeachers || 0,
      href: '/dashboard/teachers',
      tone: 'amber' as const,
    },
    {
      key: 'cases',
      label: 'Open help requests',
      detail: 'Parent, student, and school issues in Office Center',
      count: attention?.openHelpCases || 0,
      href: '/dashboard/office?workspace=cases',
      tone: 'sky' as const,
    },
    {
      key: 'feedback',
      label: 'New feedback & questions',
      detail: 'Unread messages waiting for a reply',
      count: attention?.newFeedback || 0,
      href: '/dashboard/office?workspace=feedback',
      tone: 'sky' as const,
    },
  ];
  const urgentItems = attentionItems.filter((item) => item.count > 0);
  const totalUrgent = urgentItems.reduce((sum, item) => sum + item.count, 0);

  return (
    <div className="space-y-6">

      {/* Stats Grid */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Live Stats</p>
          <button onClick={onRefresh} disabled={dataLoading}
            className="flex items-center gap-1.5 px-3 py-1.5 text-[10px] font-black uppercase tracking-widest text-muted-foreground hover:text-foreground bg-card shadow-sm hover:bg-muted border border-border rounded-xl transition-all disabled:opacity-40">
            <ArrowPathIcon className={`w-3.5 h-3.5 ${dataLoading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-6">
          {dataLoading
            ? Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="bg-card/90 backdrop-blur-2xl border border-border/80 rounded-3xl p-4 sm:p-6 shadow-xl animate-pulse">
                <div className="h-10 w-10 bg-muted rounded-xl mb-4" />
                <div className="h-8 bg-muted rounded w-1/2 mb-2" />
                <div className="h-4 bg-card shadow-sm rounded w-2/3" />
              </div>
            ))
            : stats.map(({ label, value, icon: Icon, gradient }) => (
              <div key={label} className="bg-card shadow-sm border border-border border-t-2 border-t-brand-red-600 rounded-xl p-5 sm:p-7 hover:bg-white/8 transition-all group relative overflow-hidden">
                <div className={`absolute top-0 right-0 w-24 h-24 bg-gradient-to-br ${gradient} opacity-[0.03] blur-2xl -mr-12 -mt-12 group-hover:scale-150 transition-transform`} />
                <div className="flex items-start justify-between mb-5 relative z-10">
                  <div className={`w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-gradient-to-br ${gradient} flex items-center justify-center shadow-xl group-hover:scale-110 transition-transform`}>
                    <Icon className="h-5 w-5 sm:h-6 sm:w-6 text-foreground" />
                  </div>
                  <span className="text-[8px] sm:text-[10px] font-black text-brand-red-600 uppercase tracking-[0.2em] bg-brand-red-600/5 px-2 py-0.5 rounded-full border border-brand-red-600/20">Live</span>
                </div>
                <p className="text-2xl sm:text-4xl font-black text-foreground tracking-tight tabular-nums relative z-10">{value}</p>
                <p className="text-[10px] sm:text-xs text-muted-foreground font-black uppercase tracking-widest mt-1.5 relative z-10">{label}</p>
              </div>
            ))}
        </div>
      </div>

      {/* Urgent Attention Queue: Payments, Approvals, Teacher Onboarding, Help & Feedback */}
      {!dataLoading && (
        urgentItems.length > 0 ? (
          <section className="rounded-2xl border border-amber-500/35 bg-amber-500/5 p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-2.5 w-2.5 rounded-full bg-rose-500" />
                <h2 className="text-sm font-black uppercase tracking-wider text-foreground">
                  Needs Your Attention
                </h2>
                <span className="rounded-full bg-rose-600 px-2 py-0.5 text-xs font-bold tabular-nums text-white">
                  {totalUrgent}
                </span>
              </div>
              <div className="flex items-center gap-3 text-xs font-semibold">
                <Link href="/dashboard/approvals" className="text-primary hover:underline">Approvals</Link>
                <Link href="/dashboard/finance?workspace=payments" className="text-primary hover:underline">Payments</Link>
                <Link href="/dashboard/office?workspace=cases" className="text-primary hover:underline">Office</Link>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {urgentItems.map((item) => {
                const badgeClass =
                  item.tone === 'rose'
                    ? 'bg-rose-600 text-white'
                    : item.tone === 'amber'
                      ? 'bg-amber-700 text-white'
                      : 'bg-sky-700 text-white';
                return (
                  <Link
                    key={item.key}
                    href={item.href}
                    className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-3.5 py-3 hover:border-primary/50 hover:bg-muted/30 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-foreground truncate">{item.label}</p>
                      <p className="text-xs text-muted-foreground truncate mt-0.5">{item.detail}</p>
                    </div>
                    <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold tabular-nums ${badgeClass}`}>
                      {item.count}
                    </span>
                  </Link>
                );
              })}
            </div>
          </section>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/5 px-4 py-3 text-sm">
            <p className="font-semibold text-emerald-900 dark:text-emerald-200">
              All clear — no pending payments, onboarding approvals, or unread requests.
            </p>
            <div className="flex items-center gap-3 text-xs font-semibold">
              <Link href="/dashboard/approvals" className="text-primary hover:underline">Approvals</Link>
              <Link href="/dashboard/finance?workspace=payments" className="text-primary hover:underline">Payments</Link>
              <Link href="/dashboard/teachers" className="text-primary hover:underline">Teachers</Link>
            </div>
          </div>
        )
      )}

      {/* Quick Push Exam Study Materials to Student Overview (Admin + Teacher parity) */}
      <TeacherQuickMaterialsCard />

      {/* Partner Schools Track Overview — collapsed by default so the dashboard stays quiet */}
      <div className="rounded-2xl border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <span className="text-sm font-semibold text-foreground">Partner Schools Track Overview</span>
            <span className="ml-2 text-xs text-muted-foreground">
              {dataLoading ? 'Loading…' : `${partnerSchoolStats.length} school${partnerSchoolStats.length === 1 ? '' : 's'}`}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <Link
              href="/dashboard/finance?workspace=invoices&ops=invoices"
              className="text-xs font-semibold text-primary hover:underline"
            >
              Open Finance
            </Link>
            <button
              type="button"
              onClick={() => setShowTracks((open) => !open)}
              className="min-h-9 rounded-xl border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted"
            >
              {showTracks ? 'Hide' : 'Show'}
            </button>
          </div>
        </div>

        {showTracks && (
          <div className="border-t border-border p-4 sm:p-5">
            {dataLoading ? (
              <div className="space-y-3">
                {[1, 2].map(i => <div key={i} className="h-24 bg-muted animate-pulse rounded-xl" />)}
              </div>
            ) : partnerSchoolStats.length === 0 ? (
              <div className="text-center py-8 border border-dashed border-border rounded-xl">
                <p className="text-xs text-muted-foreground">No partner schools available.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 max-h-[520px] overflow-y-auto pr-1 custom-scrollbar">
                {[...partnerSchoolStats].sort((a, b) => {
                  const aActivity = a.termEnrolments + a.holidayEnrolments + a.termRevenue + a.holidayRevenue;
                  const bActivity = b.termEnrolments + b.holidayEnrolments + b.termRevenue + b.holidayRevenue;
                  if (aActivity !== bActivity) return bActivity - aActivity;
                  return a.schoolName.localeCompare(b.schoolName);
                }).map((school: any) => {
                  const hasActivity = (school.termEnrolments + school.holidayEnrolments + school.termRevenue + school.holidayRevenue) > 0;
                  return (
                    <div key={school.schoolId} className={`border rounded-2xl p-4 space-y-3 transition-all ${hasActivity ? 'bg-card border-border' : 'bg-muted/20 border-border/50 opacity-75'}`}>
                      <div className="flex justify-between items-start pb-2.5 border-b border-border/60">
                        <div className="min-w-0 flex-1 pr-3">
                          <h3 className="font-bold text-foreground text-sm truncate">{school.schoolName}</h3>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            Commission: {school.commissionRate}%
                          </p>
                        </div>
                        {hasActivity && (
                          <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 px-2 py-0.5 rounded-full">Active</span>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="p-3 bg-indigo-500/5 border border-indigo-500/15 rounded-xl space-y-1">
                          <span className="text-xs font-bold text-indigo-700 dark:text-indigo-300 block">Regular Term</span>
                          <div className="flex justify-between text-xs">
                            <span className="text-muted-foreground">Enrolments</span>
                            <span className="font-bold text-foreground tabular-nums">{school.termEnrolments}</span>
                          </div>
                          <div className="flex justify-between text-xs">
                            <span className="text-muted-foreground">Paid</span>
                            <span className="font-bold text-foreground tabular-nums">₦{school.termRevenue.toLocaleString()}</span>
                          </div>
                          <div className="pt-1.5 border-t border-indigo-500/10 space-y-0.5 text-[11px]">
                            <div className="flex justify-between">
                              <span className="text-muted-foreground">School share</span>
                              <span className="font-semibold text-foreground tabular-nums">₦{school.schoolSettlement.toLocaleString()}</span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-muted-foreground">Platform</span>
                              <span className="font-semibold text-foreground tabular-nums">₦{school.platformRevenue.toLocaleString()}</span>
                            </div>
                          </div>
                        </div>

                        <div className="p-3 bg-amber-500/5 border border-amber-500/15 rounded-xl flex flex-col justify-between">
                          <div className="space-y-1">
                            <span className="text-xs font-bold text-amber-800 dark:text-amber-300 block">Holiday Program</span>
                            <div className="flex justify-between text-xs">
                              <span className="text-muted-foreground">Enrolments</span>
                              <span className="font-bold text-foreground tabular-nums">{school.holidayEnrolments}</span>
                            </div>
                            <div className="flex justify-between text-xs">
                              <span className="text-muted-foreground">Revenue</span>
                              <span className="font-bold text-foreground tabular-nums">₦{school.holidayRevenue.toLocaleString()}</span>
                            </div>
                          </div>
                          <div className="text-[11px] text-muted-foreground pt-1.5 border-t border-amber-500/10 mt-2">
                            Subsidized · No settlements
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>


      {/* School Billing Records */}
      <div className="bg-card/90 backdrop-blur-2xl border border-border/80 rounded-3xl p-6 sm:p-8 relative overflow-hidden shadow-xl">
        <div className="absolute top-0 right-0 w-48 h-48 bg-primary/5 blur-[80px] -mr-24 -mt-24 pointer-events-none" />
        <div className="relative z-10">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
            <div>
              <p className="text-[9px] font-black text-brand-red-accent uppercase tracking-[0.4em]">Finance</p>
              <h2 className="text-xl font-black text-foreground uppercase tracking-tight mt-0.5">School Billing Records</h2>
            </div>
            <Link href="/dashboard/finance?workspace=invoices&ops=invoices"
              className="px-4 py-2 text-[9px] font-black uppercase tracking-widest border border-border text-muted-foreground hover:text-foreground hover:border-primary/40 rounded-xl transition-all flex items-center gap-1.5">
              <BanknotesIcon className="w-3.5 h-3.5" /> Full Billing View
            </Link>
          </div>

          {dataLoading ? (
            <div className="space-y-2">
              {[1, 2, 3].map(i => <div key={i} className="h-14 bg-muted animate-pulse rounded-xl" />)}
            </div>
          ) : schoolPayments.length === 0 ? (
            <div className="text-center py-10 border border-dashed border-border rounded-xl">
              <BanknotesIcon className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
              <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">No school invoices yet</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left min-w-[600px]">
                <thead>
                  <tr className="border-b border-border">
                    <th className="pb-3 text-[9px] font-black text-muted-foreground uppercase tracking-widest">School</th>
                    <th className="pb-3 text-[9px] font-black text-muted-foreground uppercase tracking-widest">Invoice #</th>
                    <th className="pb-3 text-[9px] font-black text-muted-foreground uppercase tracking-widest text-right">Amount</th>
                    <th className="pb-3 text-[9px] font-black text-muted-foreground uppercase tracking-widest text-center">Status</th>
                    <th className="pb-3 text-[9px] font-black text-muted-foreground uppercase tracking-widest">Due</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {schoolPayments.map(inv => {
                    const sym = inv.currency === 'NGN' ? '₦' : inv.currency === 'USD' ? '$' : inv.currency;
                    const isPaid = inv.status === 'paid';
                    const isOverdue = inv.status === 'overdue';
                    const dueDate = inv.due_date
                      ? new Date(inv.due_date).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' })
                      : '—';
                    return (
                      <tr key={inv.id} className="group hover:bg-white/[0.02] transition-colors">
                        <td className="py-3.5">
                          <div className="flex items-center gap-2">
                            <BuildingOfficeIcon className="w-4 h-4 text-muted-foreground flex-shrink-0" />
                            <span className="text-sm font-bold text-foreground truncate max-w-[160px]">
                              {(inv.schools as any)?.name ?? 'Unknown School'}
                            </span>
                          </div>
                        </td>
                        <td className="py-3.5"><span className="text-xs font-mono text-muted-foreground">{inv.invoice_number}</span></td>
                        <td className="py-3.5 text-right"><span className="text-sm font-black text-foreground">{sym}{inv.amount.toLocaleString()}</span></td>
                        <td className="py-3.5 text-center">
                          <span className={`inline-flex items-center px-2.5 py-1 text-[9px] font-black uppercase tracking-widest rounded-full border ${isPaid ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20' :
                              isOverdue ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20' :
                                'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20'
                            }`}>
                            {isPaid ? '✓ Paid' : isOverdue ? 'Overdue' : inv.status}
                          </span>
                        </td>
                        <td className="py-3.5">
                          <span className={`text-xs font-bold ${isOverdue ? 'text-rose-600 dark:text-rose-400' : 'text-muted-foreground'}`}>{dueDate}</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Recent Activity */}
          <div className="bg-background border border-border rounded-xl p-6 sm:p-8 shadow-2xl">
            <div className="flex items-center justify-between mb-8">
              <div>
                <h2 className="text-xl font-black text-foreground tracking-tight">Recent Activity</h2>
                <p className="text-xs text-muted-foreground font-medium uppercase tracking-widest mt-1">Live Platform Pulse</p>
              </div>
              <button onClick={onRefresh}
                className="p-3 rounded-xl bg-card shadow-sm hover:bg-muted text-muted-foreground hover:text-foreground border border-border transition-all group">
                <ArrowPathIcon className={`w-4 h-4 ${dataLoading ? 'animate-spin' : 'group-active:rotate-180 transition-transform'}`} />
              </button>
            </div>
            {dataLoading ? (
              <div className="space-y-4">
                {[1, 2, 3, 4].map(i => (
                  <div key={i} className="flex items-center gap-4 animate-pulse">
                    <div className="w-11 h-11 bg-card shadow-sm rounded-xl flex-shrink-0" />
                    <div className="flex-1 space-y-3">
                      <div className="h-4 bg-card shadow-sm rounded w-3/4" />
                      <div className="h-3 bg-card shadow-sm rounded w-1/2 opacity-50" />
                    </div>
                  </div>
                ))}
              </div>
            ) : activities.length === 0 ? (
              <div className="text-center py-16 bg-white/[0.02] border border-dashed border-border rounded-xl">
                <div className="w-16 h-16 bg-card shadow-sm rounded-full flex items-center justify-center mx-auto mb-4 border border-border">
                  <ClipboardDocumentListIcon className="w-8 h-8 text-muted-foreground" />
                </div>
                <p className="text-muted-foreground font-bold uppercase tracking-widest text-xs">No recent activity yet</p>
              </div>
            ) : (
              <div className="space-y-2">
                {activities.map((a) => (
                  <div key={a.id} className="group flex items-start gap-4 p-4 rounded-xl hover:bg-white/[0.03] transition-all border border-transparent hover:border-border">
                    <div className={`w-11 h-11 rounded-xl flex items-center justify-center flex-shrink-0 shadow-lg ${a.color} group-hover:scale-110 transition-transform`}>
                      <a.icon className="h-5 w-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-foreground text-sm tracking-tight group-hover:text-primary transition-colors uppercase leading-none mt-1">{a.title}</p>
                      <p className="text-xs text-muted-foreground mt-2 font-medium truncate">{a.desc}</p>
                    </div>
                    <span className="text-[10px] font-black text-muted-foreground uppercase tracking-widest whitespace-nowrap mt-1 bg-card shadow-sm px-2 py-0.5 rounded-full border border-border">
                      {a.time}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
    </div>
  );
}
