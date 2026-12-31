import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:geolocator/geolocator.dart';
import 'package:latlong2/latlong.dart';
import 'api.dart';
import 'screens.dart';
import 'ui.dart';

class PublicMapScreen extends StatefulWidget {
  const PublicMapScreen({super.key});
  @override
  State<PublicMapScreen> createState() => _PublicMapState();
}

class _PublicMapState extends State<PublicMapScreen> with Busy {
  final map = MapController();
  List<dynamic> items = [];
  String? category;
  double zoom = 6.5;
  Timer? pending;
  bool logged = false;

  @override
  void initState() {
    super.initState();
    storage.read(key: 'refresh').then((t) {
      if (mounted) setState(() => logged = t != null);
    });
  }

  @override
  void dispose() {
    pending?.cancel();
    super.dispose();
  }

  /// Charge la zone affichée, après une courte pause dans les mouvements.
  void schedule() {
    pending?.cancel();
    pending = Timer(const Duration(milliseconds: 700), () async {
      if (!mounted) return;
      final b = map.camera.visibleBounds;
      try {
        final data = await api('/public/reports?bbox=${b.west},${b.south},${b.east},${b.north}') as List<dynamic>;
        if (mounted) setState(() => items = data);
      } catch (_) {
        say('Carte non actualisée. Vérifiez votre réseau.');
      }
    });
  }

  LatLng point(dynamic r) => LatLng((r['latitude'] as num).toDouble(), (r['longitude'] as num).toDouble());

  /// Regroupement par grille, dont la maille suit le zoom.
  List<List<dynamic>> get clusters {
    final size = zoom >= 15 ? 0.0001 : 40 / (1 << zoom.floor().clamp(0, 20));
    final cells = <String, List<dynamic>>{};
    for (final r in items) {
      if (category != null && r['category']['name'] != category) continue;
      final p = point(r);
      cells.putIfAbsent('${(p.latitude / size).floor()}:${(p.longitude / size).floor()}', () => []).add(r);
    }
    return cells.values.toList();
  }

  Future<void> locate() => run(() async {
        var permission = await Geolocator.checkPermission();
        if (permission == LocationPermission.denied) permission = await Geolocator.requestPermission();
        if (permission == LocationPermission.denied || permission == LocationPermission.deniedForever) {
          throw ApiError('Autorisez la localisation dans les réglages.');
        }
        final p = await Geolocator.getCurrentPosition();
        map.move(LatLng(p.latitude, p.longitude), 15);
      });

  void show(dynamic r) => showModalBottomSheet<void>(
        context: context,
        showDragHandle: true,
        builder: (sheet) => SafeArea(
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            ListTile(title: Text('${r['category']['name']}'), subtitle: StatusBadge(r['status'] as String, labels[r['status']]!)),
            if (logged) ...[
              FilledButton(
                onPressed: () {
                  Navigator.pop(sheet);
                  run(() async {
                    await api('/reports/${r['id']}/confirmations', body: {});
                    say('Merci pour la confirmation.');
                  });
                },
                child: const Text('Le problème est toujours là'),
              ),
              TextButton(
                onPressed: () {
                  Navigator.pop(sheet);
                  run(() async {
                    await api('/reports/${r['id']}/flags', body: {'reason': 'Erreur ou abus signalé depuis la carte'});
                    say('Merci, un agent vérifiera.');
                  });
                },
                child: const Text('Signaler une erreur ou un abus'),
              ),
            ],
          ]),
        ),
      );

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Carte publique')),
        floatingActionButton: FloatingActionButton(onPressed: locate, tooltip: 'Me localiser', child: const Icon(Icons.my_location)),
        body: Column(children: [
          if (busy) const LinearProgressIndicator(),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.all(8),
            child: Row(children: [
              for (final name in <String?>[null, ...{for (final r in items) r['category']['name'] as String}])
                Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: ChoiceChip(
                    label: Text(name ?? 'Toutes'),
                    selected: category == name,
                    onSelected: (_) => setState(() => category = name),
                  ),
                ),
            ]),
          ),
          Expanded(
            child: FlutterMap(
              mapController: map,
              options: MapOptions(
                // Toute la Côte d'Ivoire.
                initialCenter: const LatLng(7.54, -5.55),
                initialZoom: 6.5,
                onMapReady: schedule,
                onPositionChanged: (camera, _) {
                  schedule();
                  if (camera.zoom.floor() != zoom.floor()) setState(() => zoom = camera.zoom);
                },
              ),
              children: [
                TileLayer(urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', userAgentPackageName: 'ci.civism.civism'),
                MarkerLayer(markers: [
                  for (final group in clusters)
                    Marker(
                      point: point(group.first),
                      width: 48,
                      height: 48,
                      child: group.length == 1
                          ? IconButton(
                              tooltip: '${group.first['category']['name']}',
                              icon: const Icon(Icons.location_pin, color: forest),
                              onPressed: () => show(group.first),
                            )
                          : GestureDetector(
                              onTap: () => map.move(point(group.first), zoom + 2),
                              child: CircleAvatar(backgroundColor: works, foregroundColor: ink, child: Text('${group.length}')),
                            ),
                    ),
                ]),
                const SimpleAttributionWidget(source: Text('OpenStreetMap')),
              ],
            ),
          ),
        ]),
      );
}
