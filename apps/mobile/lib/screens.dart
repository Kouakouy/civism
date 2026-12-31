import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';
import 'package:geolocator/geolocator.dart';
import 'package:image_picker/image_picker.dart';
import 'package:uuid/uuid.dart';
import 'api.dart';
import 'profile.dart';
import 'public_map.dart';
import 'ui.dart';

const labels = {
  'SUBMITTED': 'Reçu', 'UNDER_REVIEW': 'En vérification', 'NEEDS_INFORMATION': 'Précision demandée',
  'ACCEPTED': 'Accepté', 'ASSIGNED': 'Affecté', 'IN_PROGRESS': 'En cours',
  'RESOLUTION_PROPOSED': 'Résolution proposée', 'RESOLVED': 'Résolu', 'REJECTED': 'Rejeté',
  'CLOSED': 'Clôturé', 'REOPENED': 'Réouvert',
};

/// Exécute une action réseau et affiche l'erreur sans perdre la saisie.
mixin Busy<T extends StatefulWidget> on State<T> {
  bool busy = false;

  void say(String text) {
    if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));
  }

  Future<void> run(Future<void> Function() task) async {
    if (busy) return;
    setState(() => busy = true);
    try {
      await task();
    } on ApiError catch (e) {
      say(e.message);
    } catch (_) {
      say('Connexion impossible. Vérifiez votre réseau.');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }
}

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});
  @override
  State<LoginScreen> createState() => _LoginState();
}

class _LoginState extends State<LoginScreen> with Busy {
  final phone = TextEditingController(text: '225');
  final code = TextEditingController();
  bool sent = false;

  Future<void> submit() => run(() async {
        if (!sent) {
          await api('/auth/otp/request', body: {'phone': phone.text.trim()});
          setState(() => sent = true);
          return;
        }
        final tokens = await api('/auth/otp/verify', body: {'phone': phone.text.trim(), 'code': code.text.trim()});
        await saveTokens(tokens as Map<String, dynamic>);
        if (mounted) {
          Navigator.pushReplacement(context, MaterialPageRoute(builder: (_) => const HomeScreen()));
        }
      });

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Civism')),
        body: ListView(padding: const EdgeInsets.all(16), children: [
          const Appear(child: EmptyState(icon: Icons.location_city, text: 'Signalez un problème près de chez vous et suivez son traitement.')),
          TextField(controller: phone, keyboardType: TextInputType.phone,
              decoration: const InputDecoration(labelText: 'Numéro (225…)')),
          if (sent)
            TextField(controller: code, keyboardType: TextInputType.number,
                decoration: const InputDecoration(labelText: 'Code reçu par SMS')),
          const SizedBox(height: 16),
          FilledButton(onPressed: busy ? null : submit, child: Text(sent ? 'Se connecter' : 'Recevoir le code')),
          TextButton(
            onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const PublicMapScreen())),
            child: const Text('Voir la carte sans compte'),
          ),
          if (sent) TextButton(onPressed: () => setState(() => sent = false), child: const Text('Modifier le numéro')),
        ]),
      );
}

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});
  @override
  State<HomeScreen> createState() => _HomeState();
}

class _HomeState extends State<HomeScreen> with Busy {
  List<dynamic> reports = [];
  bool failed = false;
  String query = '';
  String group = 'Tous';
  static const groups = {
    'Tous': <String>[],
    'En attente': ['SUBMITTED', 'UNDER_REVIEW', 'NEEDS_INFORMATION', 'REOPENED'],
    'En cours': ['ACCEPTED', 'ASSIGNED', 'IN_PROGRESS', 'RESOLUTION_PROPOSED'],
    'Résolus': ['RESOLVED', 'CLOSED'],
    'Rejetés': ['REJECTED'],
  };

  List<dynamic> get visible => [
        for (final r in reports)
          if ((group == 'Tous' || groups[group]!.contains(r['status'])) &&
              '${r['reference']} ${r['description']} ${r['category']['name']}'.toLowerCase().contains(query.toLowerCase()))
            r
      ];

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => load());
  }

  Future<void> load() => run(() async {
        setState(() => failed = true); // levé si la liste arrive
        try {
          final sent = await flushPending();
          if (sent != null) say(sent);
        } catch (_) {
          say('Un signalement est en attente d’envoi.');
        }
        final data = await api('/reports/mine?pageSize=50') as List<dynamic>;
        setState(() {
          reports = data;
          failed = false;
        });
      });

  Future<void> open(Widget screen) async {
    await Navigator.push(context, MaterialPageRoute(builder: (_) => screen));
    await load();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Mes signalements'), actions: [
          IconButton(onPressed: () => open(const PublicMapScreen()), icon: const Icon(Icons.map), tooltip: 'Carte publique'),
          IconButton(onPressed: () => open(const NotificationsScreen()), icon: const Icon(Icons.notifications), tooltip: 'Notifications'),
          IconButton(onPressed: () => open(const ProfileScreen()), icon: const Icon(Icons.person), tooltip: 'Mon profil'),
        ]),
        floatingActionButton: FloatingActionButton.extended(
          onPressed: () => open(const NewReportScreen()),
          icon: const Icon(Icons.add),
          label: const Text('Signaler une anomalie'),
        ),
        body: RefreshIndicator(
          onRefresh: load,
          child: ListView(padding: const EdgeInsets.only(bottom: 96), children: [
            Padding(
              padding: const EdgeInsets.all(12),
              child: ClipRRect(
                borderRadius: BorderRadius.circular(20),
                child: SizedBox(
                  height: 170,
                  child: FlutterMap(
                    options: MapOptions(
                      initialCenter: const LatLng(7.54, -5.55),
                      initialZoom: 5.5,
                      interactionOptions: const InteractionOptions(flags: InteractiveFlag.none),
                      onTap: (_, __) => open(const PublicMapScreen()),
                    ),
                    children: [
                      TileLayer(urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', userAgentPackageName: 'ci.civism.civism'),
                      MarkerLayer(markers: [
                        for (final r in reports)
                          Marker(
                            point: LatLng((r['latitude'] as num).toDouble(), (r['longitude'] as num).toDouble()),
                            child: const Icon(Icons.location_pin, color: works),
                          ),
                      ]),
                      const SimpleAttributionWidget(source: Text('OpenStreetMap')),
                    ],
                  ),
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12),
              child: TextField(
                onChanged: (v) => setState(() => query = v),
                decoration: const InputDecoration(prefixIcon: Icon(Icons.search), labelText: 'Rechercher'),
              ),
            ),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.all(12),
              child: Row(children: [
                for (final g in groups.keys)
                  Padding(
                    padding: const EdgeInsets.only(right: 8),
                    child: ChoiceChip(label: Text(g), selected: group == g, onSelected: (_) => setState(() => group = g)),
                  ),
              ]),
            ),
            if (busy) const LinearProgressIndicator(),
            if (!busy && failed) EmptyState(icon: Icons.wifi_off, text: 'Impossible de charger vos signalements.', onRetry: load),
            if (!busy && !failed && reports.isEmpty)
              const EmptyState(icon: Icons.add_location_alt, text: 'Aucun signalement. Signalez votre première anomalie avec le bouton ci-dessous.'),
            if (reports.isNotEmpty)
              Padding(
                padding: const EdgeInsets.all(12),
                child: Wrap(spacing: 8, children: [
                  Chip(label: Text('${reports.length} envoyés')),
                  Chip(label: Text('${reports.where((r) => r['status'] == 'RESOLVED' || r['status'] == 'CLOSED').length} résolus')),
                ]),
              ),
            for (final r in visible)
              Appear(child: Card(margin: const EdgeInsets.symmetric(horizontal: 12, vertical: 6), child: ListTile(
                title: Text(r['category']['name'] as String),
                subtitle: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(r['reference'] as String),
                  StatusBadge(r['status'] as String, labels[r['status']]!),
                ]),
                onTap: () => open(DetailScreen(id: r['id'] as String)),
              ))),
          ]),
        ),
      );
}

class NewReportScreen extends StatefulWidget {
  const NewReportScreen({super.key});
  @override
  State<NewReportScreen> createState() => _NewReportState();
}

class _NewReportState extends State<NewReportScreen> with Busy {
  final description = TextEditingController();
  List<dynamic> categories = [];
  String? category;
  String key = const Uuid().v4();
  LatLng? position;
  double? accuracy;
  XFile? photo;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => load());
  }

  Future<void> load() => run(() async {
        final draft = await storage.read(key: 'draft');
        if (draft != null) {
          final d = jsonDecode(draft) as Map<String, dynamic>;
          description.text = d['description'] as String;
          category = d['category'] as String?;
          key = d['key'] as String;
        }
        final data = await api('/categories') as List<dynamic>;
        setState(() => categories = data);
      });

  Future<void> saveDraft() => storage.write(
      key: 'draft', value: jsonEncode({'description': description.text, 'category': category, 'key': key}));

  Future<void> locate() => run(() async {
        if (!await Geolocator.isLocationServiceEnabled()) throw ApiError('Activez la localisation.');
        var permission = await Geolocator.checkPermission();
        if (permission == LocationPermission.denied) permission = await Geolocator.requestPermission();
        if (permission == LocationPermission.denied || permission == LocationPermission.deniedForever) {
          throw ApiError('Autorisez la localisation dans les réglages.');
        }
        final p = await Geolocator.getCurrentPosition();
        setState(() {
          position = LatLng(p.latitude, p.longitude);
          accuracy = p.accuracy;
        });
      });

  Future<void> takePhoto() async {
    final file = await ImagePicker().pickImage(source: ImageSource.camera, maxWidth: 1600, imageQuality: 80);
    if (file != null && mounted) setState(() => photo = file);
  }

  Future<void> send() => run(() async {
        if (category == null || position == null || description.text.trim().length < 10) {
          throw ApiError('Choisissez une catégorie, la position et décrivez le problème (10 caractères).');
        }
        await saveDraft();
        await storage.write(key: 'pending', value: jsonEncode({
          'key': key,
          'photo': photo?.path,
          'body': {
            'categoryId': category,
            'description': description.text.trim(),
            'latitude': position!.latitude,
            'longitude': position!.longitude,
            if (accuracy != null) 'accuracyMeters': accuracy,
          },
        }));
        final message = (await flushPending())!;
        if (!mounted) return;
        await showDialog<void>(context: context, builder: (_) => SuccessDialog(message: message));
        if (mounted) Navigator.pop(context);
      });

  int step = 0;

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Nouveau signalement')),
        body: Stepper(
          currentStep: step,
          onStepTapped: (i) => setState(() => step = i),
          onStepContinue: busy ? null : () => step < 2 ? setState(() => step++) : send(),
          onStepCancel: step == 0 ? null : () => setState(() => step--),
          controlsBuilder: (context, d) => Padding(
            padding: const EdgeInsets.only(top: 16),
            child: Row(children: [
              FilledButton(onPressed: d.onStepContinue, child: Text(step < 2 ? 'Continuer' : 'Envoyer')),
              if (step > 0) TextButton(onPressed: d.onStepCancel, child: const Text('Retour')),
            ]),
          ),
          steps: [
            Step(
              title: const Text('Problème'),
              isActive: step >= 0,
              content: Column(children: [
                if (busy) const LinearProgressIndicator(),
                Wrap(spacing: 8, runSpacing: 8, children: [
                  for (final c in categories)
                    ChoiceChip(
                      label: Text(c['name'] as String),
                      selected: category == c['id'],
                      onSelected: (_) {
                        setState(() => category = c['id'] as String);
                        saveDraft();
                      },
                    ),
                ]),
                const SizedBox(height: 16),
                TextField(controller: description, maxLines: 4, maxLength: 1000, onChanged: (_) => saveDraft(),
                    decoration: const InputDecoration(labelText: 'Description')),
              ]),
            ),
            Step(
              title: const Text('Lieu'),
              isActive: step >= 1,
              content: Column(children: [
                OutlinedButton.icon(
                  onPressed: busy ? null : locate,
                  icon: const Icon(Icons.my_location),
                  label: Text(position == null
                      ? 'Utiliser ma position'
                      : accuracy == null ? 'Repère placé à la main' : 'Position précise à ${accuracy!.round()} m'),
                ),
                const Text('Ou touchez la carte pour placer le repère.'),
                SizedBox(
                  height: 260,
                  child: FlutterMap(
                    key: ValueKey(accuracy),
                    options: MapOptions(
                      initialCenter: position ?? const LatLng(5.35, -4.02),
                      initialZoom: position == null ? 11 : 17,
                      onTap: (_, point) => setState(() {
                        position = point;
                        accuracy = null;
                      }),
                    ),
                    children: [
                      TileLayer(urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', userAgentPackageName: 'ci.civism.civism'),
                      if (position != null)
                        MarkerLayer(markers: [Marker(point: position!, child: const Icon(Icons.location_pin, color: Colors.red))]),
                      const SimpleAttributionWidget(source: Text('OpenStreetMap')),
                    ],
                  ),
                ),
              ]),
            ),
            Step(
              title: const Text('Photo et envoi'),
              isActive: step >= 2,
              content: OutlinedButton.icon(
                onPressed: busy ? null : takePhoto,
                icon: AnimatedSwitcher(
                  duration: const Duration(milliseconds: 300),
                  child: Icon(photo == null ? Icons.photo_camera : Icons.check_circle, key: ValueKey(photo == null)),
                ),
                label: Text(photo == null ? 'Prendre une photo' : 'Reprendre la photo'),
              ),
            ),
          ],
        ),
      );
}

class SuccessDialog extends StatelessWidget {
  const SuccessDialog({super.key, required this.message});
  final String message;
  @override
  Widget build(BuildContext context) => AlertDialog(
        icon: TweenAnimationBuilder<double>(
          tween: Tween(begin: 0, end: 1),
          duration: MediaQuery.of(context).disableAnimations ? Duration.zero : const Duration(milliseconds: 700),
          curve: Curves.elasticOut,
          builder: (_, v, child) => Transform.scale(scale: v, child: child),
          child: const Icon(Icons.check_circle, size: 72, color: Color(0xFF0F5C45)),
        ),
        content: Text(message, textAlign: TextAlign.center),
        actions: [TextButton(onPressed: () => Navigator.pop(context), child: const Text('Continuer'))],
      );
}

class DetailScreen extends StatefulWidget {
  const DetailScreen({super.key, required this.id});
  final String id;
  @override
  State<DetailScreen> createState() => _DetailState();
}

class _DetailState extends State<DetailScreen> with Busy {
  Map<String, dynamic>? report;
  final answer = TextEditingController();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => load());
  }

  Future<void> load() => run(() async {
        final data = await api('/reports/${widget.id}') as Map<String, dynamic>;
        setState(() => report = data);
      });

  Future<void> withdraw() => run(() async {
        final ok = await showDialog<bool>(
          context: context,
          builder: (d) => AlertDialog(
            title: const Text('Retirer ce signalement ?'),
            actions: [
              TextButton(onPressed: () => Navigator.pop(d, false), child: const Text('Annuler')),
              FilledButton(onPressed: () => Navigator.pop(d, true), child: const Text('Retirer')),
            ],
          ),
        );
        if (ok != true) return;
        await api('/reports/${widget.id}/withdraw', body: {});
        if (mounted) Navigator.pop(context);
      });

  Future<void> edit() => run(() async {
        final text = TextEditingController(text: report!['description'] as String);
        final value = await showDialog<String>(
          context: context,
          builder: (d) => AlertDialog(
            title: const Text('Modifier la description'),
            content: TextField(controller: text, maxLines: 4, maxLength: 1000),
            actions: [TextButton(onPressed: () => Navigator.pop(d, text.text.trim()), child: const Text('Enregistrer'))],
          ),
        );
        if (value == null) return;
        final data = await api('/reports/${widget.id}/edit', body: {'description': value});
        setState(() => report = data as Map<String, dynamic>);
      });

  Future<void> reply() => run(() async {
        final data = await api('/reports/${widget.id}/reply', body: {'message': answer.text.trim()});
        setState(() => report = data as Map<String, dynamic>);
        answer.clear();
      });

  @override
  Widget build(BuildContext context) {
    final r = report;
    return Scaffold(
      appBar: AppBar(title: Text(r?['reference'] as String? ?? 'Signalement')),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        if (busy) const LinearProgressIndicator(),
        if (r != null) ...[
          Text(labels[r['status']]!, style: Theme.of(context).textTheme.titleLarge),
          Pipeline(r['status'] as String),
          if (r['status'] == 'SUBMITTED')
            Wrap(spacing: 8, children: [
              OutlinedButton.icon(onPressed: busy ? null : edit, icon: const Icon(Icons.edit), label: const Text('Modifier')),
              TextButton.icon(onPressed: busy ? null : withdraw, icon: const Icon(Icons.delete), label: const Text('Retirer')),
            ]),
          const SizedBox(height: 16),
          Text(r['description'] as String),
          const SizedBox(height: 12),
          ClipRRect(
            borderRadius: BorderRadius.circular(16),
            child: SizedBox(
              height: 160,
              child: FlutterMap(
                options: MapOptions(
                  initialCenter: LatLng((r['latitude'] as num).toDouble(), (r['longitude'] as num).toDouble()),
                  initialZoom: 16,
                  interactionOptions: const InteractionOptions(flags: InteractiveFlag.none),
                ),
                children: [
                  TileLayer(urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', userAgentPackageName: 'ci.civism.civism'),
                  MarkerLayer(markers: [
                    Marker(
                      point: LatLng((r['latitude'] as num).toDouble(), (r['longitude'] as num).toDouble()),
                      child: const Icon(Icons.location_pin, color: works),
                    ),
                  ]),
                  const SimpleAttributionWidget(source: Text('OpenStreetMap')),
                ],
              ),
            ),
          ),
          FutureBuilder<String?>(
            future: storage.read(key: 'access'),
            builder: (context, token) => !token.hasData
                ? const SizedBox.shrink()
                : Column(children: [
                    for (final p in r['photos'] as List<dynamic>)
                      Padding(
                        padding: const EdgeInsets.only(top: 12),
                        child: Image.network(
                          '$baseUrl/reports/photos/${p['id']}',
                          headers: {'Authorization': 'Bearer ${token.data}'},
                          semanticLabel: 'Photo du signalement',
                          errorBuilder: (_, __, ___) => const Text('Photo indisponible.'),
                        ),
                      ),
                  ]),
          ),
          if (r['status'] == 'NEEDS_INFORMATION') ...[
            TextField(controller: answer, maxLength: 500, decoration: const InputDecoration(labelText: 'Votre précision')),
            FilledButton(onPressed: busy ? null : reply, child: const Text('Envoyer la précision')),
          ],
          for (final h in r['history'] as List<dynamic>)
            ListTile(
              title: Text(labels[h['toStatus']]!),
              subtitle: Text((h['publicMessage'] ?? '') as String),
            ),
        ],
      ]),
    );
  }
}

class NotificationsScreen extends StatelessWidget {
  const NotificationsScreen({super.key});
  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Notifications')),
        body: FutureBuilder<dynamic>(
          future: () async {
            final all = await api('/reports/notifications') as List<dynamic>;
            final only = await storage.read(key: 'notify_important') == 'yes';
            const major = ['NEEDS_INFORMATION', 'REJECTED', 'RESOLVED'];
            return only ? [for (final n in all) if (major.contains(n['toStatus'])) n] : all;
          }(),
          builder: (context, s) {
            if (s.hasError) return const Center(child: Text('Chargement impossible.'));
            if (!s.hasData) return const Center(child: CircularProgressIndicator());
            final items = s.data as List<dynamic>;
            if (items.isEmpty) return const Center(child: Text('Aucune notification.'));
            return ListView(children: [
              for (final n in items)
                ListTile(
                  title: Text(labels[n['toStatus']]!),
                  subtitle: Text((n['publicMessage'] ?? '') as String),
                  onTap: () => Navigator.push(context,
                      MaterialPageRoute(builder: (_) => DetailScreen(id: n['reportId'] as String))),
                ),
            ]);
          },
        ),
      );
}

class _PublicMapState extends State<PublicMapScreen> with Busy {
  List<dynamic> items = [];

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => run(() async {
          // District d'Abidjan.
          final data = await api('/public/reports?bbox=-4.5,5.1,-3.6,5.7') as List<dynamic>;
          setState(() => items = data);
        }));
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Carte publique')),
        body: FlutterMap(
          options: const MapOptions(initialCenter: LatLng(5.35, -4.02), initialZoom: 11),
          children: [
            TileLayer(urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', userAgentPackageName: 'ci.civism.civism'),
            MarkerLayer(markers: [
              for (final r in items)
                Marker(
                  point: LatLng((r['latitude'] as num).toDouble(), (r['longitude'] as num).toDouble()),
                  child: IconButton(
                    icon: Icon(Icons.location_pin, color: r['status'] == 'RESOLVED' ? Colors.green : Colors.indigo),
                    tooltip: '${r['category']['name']}',
                    onPressed: () => showModalBottomSheet<void>(
                      context: context,
                      showDragHandle: true,
                      builder: (sheet) => ListTile(
                        title: Text('${r['category']['name']}'),
                        subtitle: Text(labels[r['status']]!),
                        trailing: FilledButton(
                          onPressed: () {
                            Navigator.pop(sheet);
                            run(() async {
                              await api('/reports/${r['id']}/confirmations', body: {});
                              say('Merci pour la confirmation.');
                            });
                          },
                          child: const Text('Toujours là'),
                        ),
                      ),
                    ),
                  ),
                ),
            ]),
            const SimpleAttributionWidget(source: Text('OpenStreetMap')),
          ],
        ),
      );
}
