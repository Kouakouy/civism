import { DatePipe } from '@angular/common';
import { Component, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { api } from './api';

const ROLES: Record<string, string> = { CITIZEN: 'Citoyen', AGENT: 'Agent', SUPERVISOR: 'Superviseur', ADMIN: 'Administrateur' };
const STATES: Record<string, string> = { PLANNED: 'Planifiées', IN_PROGRESS: 'En cours', DONE: 'Terminées', CANCELLED: 'Annulées' };

@Component({
  selector: 'app-users',
  imports: [FormsModule, DatePipe],
  template: `
  <nav class="bar"><h1>Utilisateurs</h1>
    @for (d of [7, 30, 90]; track d) { <button [class.on]="days === d" (click)="days = d; load()">{{ d }} j</button> }</nav>
  @if (error()) { <p role="alert">{{ error() }}</p> }
  @if (stats(); as s) {
    <div class="kpis">
      @for (r of s.roles; track r.role) { <div class="card kpi"><span>{{ roles[r.role] }}(s)</span><strong>{{ r.n }}</strong></div> }
      <div class="card kpi"><span>Nouveaux inscrits</span><strong>{{ s.newUsers }}</strong></div>
      <div class="card kpi"><span>Citoyens actifs</span><strong>{{ s.activeCitizens }}</strong></div>
      <div class="card kpi"><span>Codes OTP demandés</span><strong>{{ s.otpCodes }}</strong></div>
    </div>
    <div class="grid">
      <div class="card"><h2>Charge par agent</h2>
        @for (a of s.load; track a.id) { <p><b>{{ a.name }}</b> : {{ a.open }} en cours, {{ a.done }} résolus</p> }
        @empty { <p>Aucun dossier affecté.</p> }</div>
      <div class="card"><h2>Interventions</h2>
        @for (i of s.interventions; track i.status) { <p>{{ states[i.status] }} : <b>{{ i.n }}</b></p> }
        @empty { <p>Aucune intervention.</p> }</div>
    </div>
  }
  <div class="card table"><table>
    <thead><tr><th>Numéro</th><th>Inscrit le</th><th>Rôle</th><th>Territoire</th><th>Accès</th></tr></thead>
    <tbody>@for (u of users(); track u.id) {
      <tr><td>{{ u.phone }}</td><td>{{ u.createdAt | date: 'dd/MM/yy' }}</td>
        <td><select aria-label="Rôle" [ngModel]="u.role" (ngModelChange)="update(u.id, { role: $event })">
          @for (r of roleIds; track r) { <option [value]="r">{{ roles[r] }}</option> }</select></td>
        <td><select aria-label="Territoire" [ngModel]="u.territoryId" (ngModelChange)="update(u.id, { territoryId: $event })">
          <option [ngValue]="null">Aucun</option>
          @for (t of territories(); track t.id) { <option [ngValue]="t.id">{{ t.name }}</option> }</select></td>
        <td><button (click)="update(u.id, { isSuspended: !u.isSuspended })">{{ u.isSuspended ? 'Réactiver' : 'Suspendre' }}</button></td></tr>
    }</tbody></table>
    <button [disabled]="page === 1" (click)="page = page - 1; load()">Précédent</button>
    <button [disabled]="page * 20 >= total()" (click)="page = page + 1; load()">Suivant</button>
  </div>`,
})
export class Users {
  roles = ROLES; roleIds = Object.keys(ROLES); states = STATES; days = 30; page = 1;
  stats = signal<any>(null); users = signal<any[]>([]); total = signal(0); territories = signal<any[]>([]); error = signal('');

  constructor() { this.load(); }

  async load() {
    try {
      const [s, u, t] = await Promise.all([
        api('/admin/overview?days=' + this.days), api('/admin/users?page=' + this.page), api('/admin/territories'),
      ]);
      this.stats.set(s.data); this.territories.set(t.data); this.users.set(u.data); this.total.set(u.meta.total);
    } catch (e) { this.error.set((e as Error).message); }
  }
  async update(id: string, change: object) {
    this.error.set('');
    try { await api('/admin/users/' + id, change); } catch (e) { this.error.set((e as Error).message); }
    await this.load();
  }
}
