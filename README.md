# Hotel CM Park Event Management & Ticketing System

A multi-user hospitality event management, booking, party-pass ticketing, and real-time QR gate check-in platform built for **Hotel CM Park**.

## Core Capabilities

- **Official Hotel CM Park Branding:** Incorporates the original Hotel CM Park crest across navigation, staff verification, and party-themed digital passes.
- **Management Dashboard (`/` & `/check-in`):** Real-time event, booking, revenue, and guest check-in statistics (**Total Guests**, **Checked In**, **Pending**, **In Process**, **Entry Progress %**) with event & date filters, charts, and Supabase Realtime updates.
- **Event Management (`/events`):** Create and edit multi-venue events with dates, start/end times, capacities, ticket pricing, Veg/Non-Veg support, and per-event isolation.
- **Complete Booking Management (`/booking`):** Create, search, filter, edit, and cancel reservations with Indian mobile validation, payment tracking, and Veg/Non-Veg preferences.
- **Party-Themed Digital Passes (PNG & JPG):** High-resolution (`1080×1680`) dark-burgundy and champagne-gold VIP invitation passes featuring a dedicated pure-white QR quiet zone, exact gate entry instructions (*"Present your QR code at the Hotel CM Park gate for verification and entry. Supports partial or full group entry."*), and WhatsApp-friendly PNG/JPG exports (no PDF).
- **Concurrent QR Gate Scanner (`/scanner`):** Mobile-first rear-camera QR scanner and manual lookup with atomic row-level locking (`FOR UPDATE`) preventing duplicate check-ins, supporting partial and full group admissions, cancelled booking rejection, and event mismatch protection.
- **Role-Based Staff Access & Activity Audit (`/staff`):** Supabase Auth with **Admin / Owner**, **Manager**, and **Gate Staff** roles, staff activation/deactivation, and activity audit logs.
- **Reports & CSV Exports (`/reports`):** Event-wise, complete guest list, check-in log, pending guests, partial check-ins, Veg/Non-Veg, and payment reports exportable to CSV/Excel.

## Local Quick Start & Verification

```bash
npm install
npm run dev
npm run lint
npm test
npm run build
```

## Documentation

- [Supabase Setup & Migration Guide](./SUPABASE_SETUP.md)
- [Vercel Deployment Guide](./DEPLOYMENT.md)
