import { Component, EventEmitter, Output, computed, signal } from '@angular/core';
import { LABELS, api } from './api';

@Component({
  selector: 'app-stats',
  template: `
  <nav class="bar">
    <h1>Vue d’ensemble</h1>
    @for (d of [7, 30, 90, 365]; track d) { <button [class.on]="days() === d" (click)="load(d)">{{ d }} j</button> }
    <button (click)="csv()">Export CSV</button>
    <button (click)="pick.emit({})">Effacer les filtres</button>
  </nav>
  @if (failed()) { <p role="alert">Statistiques indisponibles.</p> }
  @if (data(); as s) {
    <div class="kpis">
      @for (k of kpis(); track k.label) { <div class="card kpi"><span>{{ k.label }}</span><strong>{{ k.value }}</strong></div> }
    </div>
    <div class="grid">
      <div class="card wide"><h2>Signalements par jour</h2>
        <div class="cols">@for (d of series(); track d.day) {
          <i [style.height.%]="100 * d.n / peak()" [title]="d.day + ' : ' + d.n"></i> }</div></div>
      <div class="card"><h2>Par statut</h2>
        @for (r of s.byStatus; track r.id) {
          <button class="hbar" (click)="pick.emit({ status: r.id })"><span>{{ labels[r.id] }}</span><b>{{ r.n }}</b>
            <i [style.width.%]="100 * r.n / total()"></i></button> } @empty { <p>Aucune donnée.</p> }</div>
      <div class="card"><h2>Par catégorie</h2>
        @for (r of s.byCategory; track r.id) {
          <button class="hbar" (click)="pick.emit({ categoryId: r.id })"><span>{{ r.name }}</span><b>{{ r.n }}</b>
            <i [style.width.%]="100 * r.n / total()"></i></button> } @empty { <p>Aucune donnée.</p> }</div>
      <div class="card"><h2>Par zone</h2>
        @for (r of s.byTerritory; track r.name) {
          <div class="hbar"><span>{{ r.name }}</span><b>{{ r.n }}</b><i [style.width.%]="100 * r.n / total()"></i></div>
        } @empty { <p>Aucune donnée.</p> }</div>
    </div>
  }`,
})
export class Stats {
  @Output() pick = new EventEmitter<{ status?: string; categoryId?: string }>();
  labels = LABELS; days = signal(30); data = signal<any>(null); failed = signal(false);
  total = computed(() => this.data()?.byStatus.reduce((a: number, r: any) => a + r.n, 0) ?? 0);
  series = computed(() => {
    const found = new Map<string, number>(this.data()?.daily.map((d: any) => [d.day, d.n]));
    return Array.from({ length: this.days() }, (_, i) => {
      const day = new Date(Date.now() - (this.days() - 1 - i) * 86_400_000).toISOString().slice(0, 10);
      return { day, n: found.get(day) ?? 0 };
    });
  });
  peak = computed(() => Math.max(1, ...this.series().map((d) => d.n)));
  kpis = computed(() => {
    const count = (...ids: string[]) =>
      this.data().byStatus.filter((r: any) => ids.includes(r.id)).reduce((a: number, r: any) => a + r.n, 0);
    const done = count('RESOLVED', 'CLOSED'), h = this.data().medianHours;
    return [
      { label: 'Reçus', value: this.total() },
      { label: 'À vérifier', value: count('SUBMITTED', 'UNDER_REVIEW', 'REOPENED') },
      { label: 'En traitement', value: count('ACCEPTED', 'ASSIGNED', 'IN_PROGRESS', 'RESOLUTION_PROPOSED') },
      { label: 'Résolus ou clôturés', value: this.total() ? Math.round((100 * done) / this.total()) + ' %' : '0 %' },
      { label: 'En retard', value: this.data().overdue },
      { label: 'Délai médian de résolution', value: h === null ? 'n/d' : h < 48 ? Math.round(h) + ' h' : Math.round(h / 24) + ' j' },
    ];
  });

  constructor() { this.load(30); }

  async load(days: number) {
    try {
      const res = await api('/staff/analytics?days=' + days);
      this.days.set(days); this.data.set(res.data); this.failed.set(false);
    } catch { this.failed.set(true); }
  }
  csv() {
    const s = this.data();
    if (!s) return;
    const rows = [
      ...s.byStatus.map((r: any) => ['statut', this.labels[r.id], r.n]),
      ...s.byCategory.map((r: any) => ['categorie', r.name, r.n]),
      ...s.byTerritory.map((r: any) => ['zone', r.name, r.n]),
    ];
    const text = '\ufeff' + rows.map((r) => r.join(';')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
    a.download = `civism-${this.days()}j.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }
}
