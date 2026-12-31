"use client";

import { ThisYear } from '@/components/ui/ThisYear';
import React from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { AtSign, Facebook, Instagram, Linkedin, Youtube, Mail, Phone, Heart, ShieldCheck } from "lucide-react";
import { contactInfo } from '@/config/brand';
import { useHasArticles, useSocialLinks } from '@/hooks/useSocialLinks';
import { TikTokMark, XMark } from './TikTokMark';


const SOCIAL_ICONS = { tiktok: TikTokMark, x: XMark, instagram: Instagram, threads: AtSign, facebook: Facebook, youtube: Youtube, linkedin: Linkedin };

const quickLinks = [
  { name: "About Story", href: "/#about" },
  { name: "Core Programs", href: "/#programs" },
  { name: "Partner With Us", href: "/school-registration" },
  { name: "Secure Portal", href: "/login" },
];

const legalLinks = [
  { name: "Privacy Policy", href: "/privacy-policy" },
  { name: "Terms of Service", href: "/terms-of-service" },
  { name: "Account Deletion", href: "/account-deletion" },
];

export default function Footer() {
  const social = useSocialLinks();
  const hasArticles = useHasArticles();
  return (
    <footer className="public-page-root relative mt-auto overflow-hidden border-t border-border bg-card font-sans text-foreground no-print">
      {/* Sharp Accent Line */}
      <div className="absolute top-0 left-0 w-full h-[3px] bg-gradient-to-r from-brand-red-600 via-primary to-transparent" />

      <div className="max-w-screen-2xl mx-auto px-3.5 sm:px-8 lg:px-20 pt-20 pb-12 relative z-10">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-16 lg:gap-24 mb-20">
          
          {/* Brand Col */}
          <div className="space-y-8 lg:col-span-5 xl:col-span-4">
            <Link href="/" className="flex items-center gap-3 group">
              <div className="w-10 h-10 flex items-center justify-center rounded-xl overflow-hidden group-hover:scale-105 transition-transform dark:bg-white shrink-0 border border-border dark:border-transparent">
                <Image src="/images/logo.png" alt="Rillcod Technologies" width={28} height={28} className="w-[85%] h-[85%] object-contain" />
              </div>
              <div className="leading-none">
                <span className="text-2xl font-black uppercase tracking-tight block leading-tight italic text-foreground">
                  RILLCOD<span className="text-brand-red-600 not-italic">.</span>
                </span>
                <span className="block text-[10px] font-black uppercase tracking-[0.25em] text-brand-red-600 dark:text-brand-red-500 mt-0.5">
                  TECHNOLOGIES
                </span>
              </div>
            </Link>
            
            <p className="text-muted-foreground text-sm leading-relaxed max-w-sm italic border-l border-border pl-5">
              Delivering elite STEM programs and curriculum across partner schools in Nigeria. From first lines of code to advanced robotics engineering.
            </p>

            {social.length > 0 && (
              <div className="space-y-3">
                <p className="text-base font-bold text-foreground">Follow us</p>
                <div className="grid max-w-sm grid-cols-2 gap-2">
                  {social.map((link) => {
                    const Icon = SOCIAL_ICONS[link.place];
                    return (
                      <a key={link.place} href={link.href} target="_blank" rel="noopener noreferrer" className="flex min-h-14 min-w-0 items-center gap-3 first:nth-last-[odd]:col-span-2 rounded-xl border border-border bg-background px-3 text-sm font-semibold text-foreground transition-colors hover:border-primary hover:text-primary">
                        <Icon className="h-5 w-5 shrink-0" /> <span className="min-w-0"><span className="block">{link.name}</span> <span className="block truncate font-normal text-muted-foreground">{link.handle}</span></span>
                      </a>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Links Grid */}
          <div className="space-y-6 lg:col-span-3 xl:col-span-2">
              <h4 className="text-[10px] font-black text-primary uppercase tracking-[0.4em] opacity-60">Main Hub</h4>
              <ul className="space-y-0">
                {(hasArticles ? [...quickLinks, { name: "Articles", href: "/articles" }] : quickLinks).map((l) => (
                   <li key={l.name}>
                     <Link href={l.href} className="inline-flex items-center min-h-11 text-xs text-muted-foreground hover:text-primary transition-colors uppercase font-bold tracking-widest">{l.name}</Link>
                   </li>
                ))}
              </ul>
          </div>

          {/* Legal */}
          <div className="hidden space-y-6 xl:col-span-2 xl:block">
              <h4 className="text-[10px] font-black text-primary uppercase tracking-[0.4em] opacity-60">Legal</h4>
              <ul className="space-y-0">
                {legalLinks.map((l) => (
                   <li key={l.name}>
                     <Link href={l.href} className="inline-flex items-center min-h-11 text-xs text-muted-foreground hover:text-primary transition-colors uppercase font-bold tracking-widest">{l.name}</Link>
                   </li>
                ))}
              </ul>
          </div>

          {/* Contact Detail */}
          <div className="space-y-6 lg:col-span-4 xl:col-span-4">
              <h4 className="text-[10px] font-black text-primary uppercase tracking-[0.4em] opacity-60">Communications</h4>
              <div className="space-y-5">
                 <div className="flex items-start gap-4 group">
                    <div className="w-9 h-9 border border-primary/10 flex items-center justify-center bg-primary/5 group-hover:bg-primary/10 transition-colors rounded-xl shadow-sm">
                       <Phone className="w-4 h-4 text-primary" />
                    </div>
                    <div>
                       <p className="text-[8px] font-black text-muted-foreground uppercase tracking-widest mb-0.5">Direct Line</p>
                       <p className="text-sm font-bold text-foreground group-hover:text-primary transition-colors">{contactInfo.phone}</p>
                    </div>
                 </div>
                 <div className="flex items-start gap-4 group">
                    <div className="w-9 h-9 border border-primary/10 flex items-center justify-center bg-primary/5 group-hover:bg-primary/10 transition-colors rounded-xl shadow-sm">
                       <Mail className="w-4 h-4 text-primary" />
                    </div>
                    <div>
                       <p className="text-[8px] font-black text-muted-foreground uppercase tracking-widest mb-0.5">Secure Email</p>
                       <p className="text-sm font-bold text-foreground group-hover:text-primary transition-colors">{contactInfo.email}</p>
                    </div>
                 </div>
              </div>
          </div>

        </div>

        {/* Bottom Bar */}
        <div className="pt-12 border-t border-border flex flex-col md:flex-row items-center justify-between gap-8">
           <div className="flex flex-col md:flex-row items-center gap-6">
              <p className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">
                 © <ThisYear /> RILLCOD TECHNOLOGIES. ALL RIGHTS RESERVED.
              </p>
              <span className="hidden md:block w-1.5 h-1.5 bg-primary/20 rounded-xl shadow-sm" />
              <p className="text-[10px] font-black text-muted-foreground uppercase tracking-widest flex items-center gap-2">
                 Built with <Heart className="w-3 h-3 text-rose-600 dark:text-rose-400" /> in Benin City
              </p>
           </div>
           
           <div className="flex items-center gap-4">
              {legalLinks.map((l) => (
                <Link key={l.name} href={l.href} className="inline-flex items-center min-h-11 text-[9px] font-bold text-muted-foreground hover:text-primary uppercase tracking-widest transition-colors">{l.name}</Link>
              ))}
           </div>
           <div className="flex items-center gap-6 px-6 py-2 bg-muted border border-border rounded-xl shadow-sm">
              <ShieldCheck className="w-3.5 h-3.5 text-primary" />
              <span className="text-[8px] font-black text-muted-foreground uppercase tracking-[0.3em]">Official Verified Node</span>
           </div>
        </div>
      </div>
    </footer>
  );
}