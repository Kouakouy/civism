import { DatePipe } from '@angular/common';
import { Component, ElementRef, ViewChild, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import * as L from 'leaflet';
import 'leaflet.markercluster';
import { LABELS, api, logged, photoUrl, save } from './api';
import { Stats } from './stats';
import { Users } from './users';

// Miroir du workflow serveur, qui reste seul juge.
const NEXT: Record<string, string[]> = {
  SUBMITTED: ['UNDER_REVIEW'], UNDER_REVIEW: ['ACCEPTED', 'NEEDS_INFORMATION', 'REJECTED'],
  NEEDS_INFORMATION: ['UNDER_REVIEW', 'REJECTED'], ASSIGNED: ['IN_PROGRESS'], IN_PROGRESS: ['RESOLUTION_PROPOSED'],
  RESOLUTION_PROPOSED: ['RESOLVED', 'IN_PROGRESS'], RESOLVED: ['CLOSED', 'REOPENED'],
  REJECTED: ['CLOSED', 'REOPENED'], CLOSED: ['REOPENED'], REOPENED: ['UNDER_REVIEW'],
};

@Component({
  selector: 'app-root',
  imports: [FormsModule, DatePipe, Stats, Users],
  template: `
  @if (me()?.mfa) {
    <nav class="side" aria-label="Navigation principale"><strong class="logo">Civism</strong>
      @for (v of views; track v.id) { @if (v.id !== 'users' || me().role === 'ADMIN') { <button [class.on]="view() === v.id" [attr.aria-current]="view() === v.id ? 'page' : null" (click)="go(v.id)">{{ v.label }}</button> } }
      <span class="who">{{ me().role }}</span><button (click)="logout()">Se déconnecter</button></nav> }
  @if (error()) { <p role="alert">{{ error() }}</p> }
  @if (!me()) {
    <section class="login">
      <h1>Connexion agent</h1>
      <label>Numéro (225…)<input [(ngModel)]="phone" inputmode="numeric"></label>
      <button (click)="requestCode()">Recevoir le code</button>
      <label>Code reçu<input [(ngModel)]="code" inputmode="numeric"></label>
      <button (click)="verify()">Se connecter</button>
    </section>
  } @else if (!me().mfa) {
    <section class="login">
      <h1>Second facteur</h1>
      <button (click)="setupTotp()">Première activation</button>
      @if (secret()) { <p>Ajoutez cette clé dans votre application d’authentification : <code>{{ secret() }}</code></p> }
      <label>Code à 6 chiffres<input [(ngModel)]="totp" inputmode="numeric"></label>
      <button (click)="verifyTotp()">Valider</button>
    </section>
  } @else {
    <div class="page">
    <div [hidden]="view() !== 'stats'" class="enter"><app-stats (pick)="filter($event); go('list')" /></div>
    <div [hidden]="view() !== 'map'" class="enter"><h1>Carte des anomalies</h1><div #map class="map"></div></div>
    @if (truncated()) { <p>Zoomez : seuls les 500 signalements les plus récents sont affichés.</p> }
    @if (view() === 'users') { <div class="enter"><app-users /></div> }
    <main [hidden]="view() === 'stats' || view() === 'users'">
      <section [hidden]="view() !== 'list'" class="enter">
        <h1>{{ total() }} signalement(s)</h1>
        <label>Statut
          <select [(ngModel)]="status" (ngModelChange)="load(1)">
            <option value="">Tous</option>
            @for (s of statuses; track s) { <option [value]="s">{{ labels[s] }}</option> }
          </select></label>
        @for (r of reports(); track r.id) {
          <button class="row" [class.on]="r.id === current()?.id" (click)="open(r.id)">
            <b>{{ r.category.name }}</b><em [attr.data-s]="r.status">{{ labels[r.status] }}</em>
            <small>{{ r.reference }}, {{ r.createdAt | date: 'dd/MM HH:mm' }}</small></button>
        } @empty { <p>Aucun signalement pour ce filtre.</p> }
        <button [disabled]="page === 1" (click)="load(page - 1)">Précédent</button>
        <button [disabled]="page * 20 >= total()" (click)="load(page + 1)">Suivant</button>
      </section>
      @if (current(); as r) {
        <article class="drawer" aria-label="Dossier" (keydown.escape)="current.set(null)">
          <button class="close" (click)="current.set(null)">Fermer</button>
          <button (click)="print()">Exporter en PDF</button>
          <ol class="pipeline" aria-label="Avancement">@for (s of steps; track s; let i = $index) { <li [class.done]="i <= step(r.status)">{{ s }}</li> }</ol>
          <h2>{{ r.category.name }} ({{ labels[r.status] }})</h2>
          <p>{{ r.description }}</p>
          <a target="_blank" rel="noopener"
             [href]="'https://www.openstreetmap.org/?mlat=' + r.latitude + '&mlon=' + r.longitude + '#map=18/' + r.latitude + '/' + r.longitude">Voir sur la carte</a>
          <div>@for (p of photos(); track p) { <img [src]="p" alt="Photo du signalement"> }</div>
          @if (agents().length && ['ACCEPTED', 'ASSIGNED', 'IN_PROGRESS'].includes(r.status)) {
            <label>Affecter à
              <select [ngModel]="r.assignee?.id" (ngModelChange)="assign($event)">
                @for (a of agents(); track a.id) { <option [value]="a.id">{{ a.name || a.phone }}</option> }
              </select></label>
          }
          <label>Message au citoyen<textarea [(ngModel)]="message"></textarea></label>
          <label>Note interne<textarea [(ngModel)]="note"></textarea></label>
          @for (to of next[r.status]; track to) { <button (click)="move(to)">Passer à « {{ labels[to] }} »</button> }
          @for (f of r.flags; track f.id) { <p role="alert">Signalé par un citoyen : {{ f.reason }}</p> }
          <h3>Interventions</h3>
          @for (i of r.interventions; track i.id) {
            <label>{{ i.team }}, {{ i.plannedAt | date: 'dd/MM HH:mm' }}
              <select [ngModel]="i.status" (ngModelChange)="setIntervention(i.id, $event)">
                <option value="PLANNED">Planifiée</option><option value="IN_PROGRESS">En cours</option>
                <option value="DONE">Terminée</option><option value="CANCELLED">Annulée</option>
              </select></label>
          }
          @if (me().role !== 'AGENT' && ['ACCEPTED', 'ASSIGNED', 'IN_PROGRESS'].includes(r.status)) {
            <label>Équipe<input [(ngModel)]="team"></label>
            <label>Date prévue<input type="datetime-local" [(ngModel)]="plannedAt"></label>
            <button [disabled]="!team || !plannedAt" (click)="plan()">Planifier</button>
          }
          <h3>Historique</h3>
          <ol>@for (h of r.history; track $index) {
            <li>{{ labels[h.toStatus] }}, {{ h.createdAt | date: 'dd/MM HH:mm' }}
              @if (h.publicMessage) { <div>Public : {{ h.publicMessage }}</div> }
              @if (h.internalNote) { <div>Interne : {{ h.internalNote }}</div> }</li>
          }</ol>
        </article>
      }
    </main>
    </div>
  }`,
})
export class App {
  views = [{ id: 'stats', label: 'Vue d’ensemble' }, { id: 'list', label: 'Signalements' }, { id: 'map', label: 'Carte' }, { id: 'users', label: 'Utilisateurs' }];
  view = signal('stats');
  steps = ['Reçu', 'Vérifié', 'Traitement', 'Résolu'];
  step(s: string) {
    return ['RESOLVED', 'CLOSED'].includes(s) ? 3 : ['ASSIGNED', 'IN_PROGRESS', 'RESOLUTION_PROPOSED'].includes(s) ? 2 : s === 'ACCEPTED' ? 1 : 0;
  }
  go(v: string) { this.view.set(v); setTimeout(() => { this.map?.invalidateSize(); this.run(() => this.fetchMap()); }); }
  print() { window.print(); }
  labels = LABELS; next = NEXT; statuses = Object.keys(LABELS);
  phone = ''; code = ''; totp = ''; secret = signal(''); status = ''; categoryId = ''; team = ''; plannedAt = ''; message = ''; note = ''; page = 1;
  me = signal<any>(null); reports = signal<any[]>([]); total = signal(0);
  current = signal<any>(null); photos = signal<string[]>([]); agents = signal<any[]>([]); error = signal('');

  truncated = signal(false);
  private map?: L.Map; private dots: L.LayerGroup = (window as any).L.markerClusterGroup(); private mapCall = 0;

  @ViewChild('map') set mapElement(el: ElementRef<HTMLElement> | undefined) {
    if (!el || this.map) return;
    this.map = L.map(el.nativeElement).setView([7.54, -5.55], 7);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap' }).addTo(this.map);
    this.dots.addTo(this.map);
    this.map.on('moveend', () => this.run(() => this.fetchMap()));
    queueMicrotask(() => this.run(() => this.fetchMap()));
  }

  async fetchMap() {
    if (!this.map || !this.map.getSize().x) return; // carte masquée
    const call = ++this.mapCall;
    const b = this.map.getBounds();
    const clamp = (v: number, max: number) => Math.max(-max, Math.min(max, v));
    const bbox = [clamp(b.getWest(), 180), clamp(b.getSouth(), 90), clamp(b.getEast(), 180), clamp(b.getNorth(), 90)];
    const res = await api(`/staff/map/reports?bbox=${bbox}` + this.query());
    if (call !== this.mapCall) return; // réponse périmée
    this.truncated.set(res.meta.truncated);
    this.dots.clearLayers();
    for (const r of res.data) {
      const color = r.status === 'RESOLVED' ? '#1f7a4d' : r.status === 'REJECTED' ? '#a3261b' : '#123c69';
      const text = `${r.reference} : ${LABELS[r.status]}`;
      L.circleMarker([r.latitude, r.longitude], { radius: 8, color, fillOpacity: 0.7 })
        .bindTooltip(text).on('click', () => this.open(r.id)).addTo(this.dots);
    }
  }

  constructor() { if (logged()) this.run(() => this.start()); }

  async run(task: () => Promise<unknown>) {
    this.error.set('');
    try { await task(); } catch (e) {
      this.error.set((e as Error).message);
      if (!logged()) this.me.set(null);
    }
  }
  async start() {
    const me = (await api('/me')).data;
    if (me.role === 'CITIZEN') { sessionStorage.clear(); throw new Error('Ce compte n’a pas accès au dashboard.'); }
    this.me.set(me);
    if (!me.mfa) return;
    if (me.role !== 'AGENT') this.agents.set((await api('/staff/agents')).data);
    await this.fetchList();
  }
  async fetchList() {
    const q = `page=${this.page}` + this.query();
    const res = await api('/staff/reports?' + q);
    this.reports.set(res.data); this.total.set(res.meta.total);
    await this.fetchMap();
  }
  private query() {
    return (this.status ? `&status=${this.status}` : '') + (this.categoryId ? `&categoryId=${this.categoryId}` : '');
  }
  filter(f: { status?: string; categoryId?: string }) {
    this.status = f.status ?? ''; this.categoryId = f.categoryId ?? ''; this.load(1);
  }
  load(page: number) { this.page = page; this.run(() => this.fetchList()); }
  requestCode() { this.run(() => api('/auth/otp/request', { phone: this.phone })); }
  verify() {
    this.run(async () => {
      save((await api('/auth/otp/verify', { phone: this.phone, code: this.code }, false)).data);
      await this.start();
    });
  }
  setupTotp() { this.run(async () => this.secret.set((await api('/auth/totp/setup', {})).data.secret)); }
  verifyTotp() {
    this.run(async () => {
      save((await api('/auth/totp/verify', { code: this.totp })).data);
      this.secret.set('');
      await this.start();
    });
  }
  logout() {
    this.run(() => api('/auth/logout', { refreshToken: sessionStorage.getItem('refresh') }));
    sessionStorage.clear(); location.reload();
  }
  open(id: string) { this.run(async () => this.show((await api('/staff/reports/' + id)).data)); }
  async show(r: any) {
    this.photos().forEach(URL.revokeObjectURL); this.photos.set([]);
    this.current.set(r); this.message = this.note = '';
    const urls = await Promise.all(r.photos.map((p: any) => photoUrl(p.id)));
    if (this.current() === r) this.photos.set(urls.filter(Boolean));
  }
  private act(path: string, body: object) {
    this.run(async () => {
      const r = await api(`/staff/reports/${this.current().id}/${path}`, body);
      await this.show(r.data); await this.fetchList();
    });
  }
  move(to: string) {
    this.act('transitions', { to, publicMessage: this.message || undefined, internalNote: this.note || undefined });
  }
  plan() { this.act('interventions', { team: this.team, plannedAt: new Date(this.plannedAt).toISOString() }); }
  setIntervention(id: string, status: string) {
    this.run(async () => this.show((await api(`/staff/interventions/${id}/status`, { status })).data));
  }
  assign(assigneeId: string) { this.act('assignments', { assigneeId }); }
}
