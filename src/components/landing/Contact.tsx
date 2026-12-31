"use client";

import React, { useState } from 'react';
import { Mail, Phone, MapPin, Send, MessageSquare, ShieldCheck, HelpCircle, Command, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { brandContact, contactInfo } from '@/config/brand';
import { fetchWithTimeoutOrThrow } from '@/lib/async-timeout';

const contactCards = () => [
  { icon: Mail, title: 'Email Us', value: contactInfo.email, sub: 'Partnership Inquiries', accent: 'text-primary', bg: 'bg-primary/10' },
  { icon: Phone, title: 'Call Us', value: contactInfo.phone, sub: brandContact.hours, accent: 'text-primary', bg: 'bg-primary/10' },
  { icon: MapPin, title: 'Our Office', value: brandContact.addressStreet, sub: brandContact.addressCity, accent: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-500/10' },
];

const Contact: React.FC = () => {
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    message: ''
  });
  const [sending, setSending] = useState(false);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    try {
      const response = await fetchWithTimeoutOrThrow('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...formData,
          subject: 'Landing Page Partnership Inquiry',
        }),
      }, 'Sending your message is taking longer than expected. Please try again.');
      const payload = await response.json().catch(() => ({} as { error?: string }));
      if (response.ok) {
        toast.success('Message sent! Our team will get back to you within 12 business hours.');
        setFormData({ name: '', email: '', message: '' });
      } else {
        throw new Error(payload.error || 'We could not send your message.');
      }
    } catch (error) {
      console.error('Public contact form submission failed', error);
      toast.error(error instanceof Error && error.message
        ? error.message
        : 'We could not send your message. Please try again or contact us directly.');
    } finally {
      setSending(false);
    }
  };

  return (
    <section id="contact" className="py-24 bg-background relative overflow-hidden">
      {/* Background Decor */}
      <div className="absolute top-0 right-0 w-[40%] h-[40%] bg-primary/5 blur-[120px] rounded-xl" />
      <div className="absolute bottom-0 left-0 w-[30%] h-[30%] bg-primary/5 blur-[100px] rounded-xl" />

      <div className="max-w-screen-2xl mx-auto px-3.5 sm:px-8 lg:px-20 relative z-10">

        {/* Section Header */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between mb-16 gap-10">
          <div>
              <div className="inline-flex items-center gap-2 mb-6 px-4 py-2 bg-card/90 backdrop-blur-2xl border border-border/80 rounded-full shadow-sm">
                 <span className="w-2 h-2 rounded-full bg-brand-red-accent animate-ping" />
                 <span className="text-[10px] font-black text-foreground uppercase tracking-widest">Get In Touch</span>
              </div>
              <h3 className="text-3xl sm:text-6xl font-black text-foreground leading-[1.05] tracking-tight uppercase">
                Let's Work <br />
                <span className="text-foreground/40 italic">Together.</span>
              </h3>
          </div>
          <p className="text-muted-foreground text-sm sm:text-lg font-medium leading-relaxed max-w-sm italic border-l-2 border-brand-red-600 pl-6">
            Whether you're a school owner or a curious parent, our team is ready to help you deploy Rillcod in your institution.
          </p>
        </div>

        <div className="grid lg:grid-cols-12 gap-10 items-start">
          
          {/* Info Side (4 Cols) */}
          <div className="lg:col-span-4 space-y-4">
            {contactCards().map((c, i) => (
              <div key={i} className="group flex items-center gap-5 bg-card/90 backdrop-blur-2xl border border-border/80 rounded-3xl p-6 hover:bg-card transition-all border-l-2 border-l-brand-red-600 shadow-xl">
                 <div className={`w-12 h-12 ${c.bg} ${c.accent} rounded-2xl flex items-center justify-center shrink-0`}>
                    <c.icon className="w-6 h-6" />
                 </div>
                 <div>
                    <h4 className="text-[9px] font-black text-muted-foreground uppercase tracking-widest mb-1">{c.title}</h4>
                    <p className="text-sm font-black text-foreground tracking-tight">{c.value}</p>
                    <p className="text-xs text-muted-foreground font-semibold mt-0.5">{c.sub}</p>
                 </div>
              </div>
            ))}

            {/* Response Notice */}
            <div className="mt-8 p-8 bg-card/90 backdrop-blur-2xl border border-border/80 rounded-3xl relative overflow-hidden group border-t-2 border-t-brand-red-600 shadow-2xl">
               <HelpCircle className="absolute -top-6 -right-6 w-32 h-32 text-primary/5 rotate-12" />
               <h5 className="text-foreground font-black uppercase text-[10px] tracking-widest mb-4 flex items-center gap-3">
                 <ShieldCheck className="w-4 h-4 text-primary" /> Quick Response
               </h5>
               <p className="text-sm text-muted-foreground leading-relaxed font-bold italic">
                 All school inquiries are responded to within 12 business hours by our dedicated partnership team.
               </p>
            </div>
          </div>

          {/* Form Side (8 Cols) */}
          <div className="lg:col-span-8">
             <div className="bg-card/90 backdrop-blur-2xl border border-border/80 rounded-3xl p-8 md:p-16 shadow-2xl relative overflow-hidden border-t-4 border-t-brand-red-600">
                <div className="absolute top-0 right-0 w-64 h-64 bg-primary/5 rounded-xl blur-[100px] pointer-events-none" />
                
                <form onSubmit={handleSubmit} className="space-y-8 relative z-10">
                   <div className="grid md:grid-cols-2 gap-8">
                      <div className="space-y-3">
                        {/* htmlFor/id, because a label that only sits next to an input is
                            not attached to it. Without the pair a screen reader falls back
                            to the placeholder, and a placeholder is not an accessible name —
                            it disappears the moment the field has any content. */}
                        <label htmlFor="contact-name" className="text-[10px] font-black text-muted-foreground uppercase tracking-widest ml-1">Your Name</label>
                        <input
                          id="contact-name"
                          type="text" name="name" value={formData.name} onChange={handleChange} required
                          placeholder="Full Name / School Name"
                          className="w-full bg-background border border-border px-6 py-5 rounded-xl text-foreground font-bold focus:outline-none focus:border-primary transition-all placeholder:text-muted-foreground/30 shadow-inner"
                        />
                      </div>
                      <div className="space-y-3">
                        <label htmlFor="contact-email" className="text-[10px] font-black text-muted-foreground uppercase tracking-widest ml-1">Email Address</label>
                        <input
                          id="contact-email"
                          type="email" name="email" value={formData.email} onChange={handleChange} required
                          placeholder="your@email.com"
                          className="w-full bg-background border border-border px-6 py-5 rounded-xl text-foreground font-bold focus:outline-none focus:border-primary transition-all placeholder:text-muted-foreground/30 shadow-inner"
                        />
                      </div>
                   </div>

                   <div className="space-y-3">
                      <label htmlFor="contact-message" className="text-[10px] font-black text-muted-foreground uppercase tracking-widest ml-1">Your Message</label>
                      <textarea
                        id="contact-message"
                        name="message" value={formData.message} onChange={handleChange} required rows={5}
                        placeholder="Tell us about your school or request..."
                        className="w-full bg-background border border-border px-6 py-5 rounded-xl text-foreground font-bold focus:outline-none focus:border-primary transition-all placeholder:text-muted-foreground/30 shadow-inner resize-none italic"
                      />
                   </div>

                   <button
                     type="submit" disabled={sending}
                     className="group flex items-center justify-center gap-4 w-full md:w-auto px-12 py-6 bg-primary text-white font-black text-xs uppercase tracking-[0.4em] rounded-xl hover:bg-primary transition-all shadow-xl shadow-primary/20 disabled:opacity-50 hover:scale-[1.02] active:scale-95"
                   >
                     {sending ? 'Sending...' : 'Send Message'}
                     <Send className="w-4 h-4 group-hover:translate-x-1 group-hover:-translate-y-1 transition-transform" />
                   </button>
                </form>
             </div>
          </div>

        </div>
      </div>
    </section>
  );
};

export default Contact;
