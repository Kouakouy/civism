import 'package:flutter/material.dart';

const ink = Color(0xFF12261F), forest = Color(0xFF0F5C45), works = Color(0xFFE8731A), paper = Color(0xFFF3F5F1);

ThemeData civicTheme(Brightness b) {
  final scheme = ColorScheme.fromSeed(seedColor: forest, brightness: b, tertiary: works);
  final radius = BorderRadius.circular(14);
  return ThemeData(
    colorScheme: scheme,
    scaffoldBackgroundColor: b == Brightness.light ? paper : null,
    appBarTheme: const AppBarTheme(backgroundColor: ink, foregroundColor: Colors.white),
    cardTheme: CardThemeData(elevation: 0, shape: RoundedRectangleBorder(borderRadius: radius, side: BorderSide(color: scheme.outlineVariant))),
    inputDecorationTheme: InputDecorationTheme(filled: true, border: OutlineInputBorder(borderRadius: radius)),
    filledButtonTheme: FilledButtonThemeData(style: FilledButton.styleFrom(minimumSize: const Size(64, 52), shape: RoundedRectangleBorder(borderRadius: radius))),
  );
}

/// Statut : icône et texte, jamais la couleur seule.
class StatusBadge extends StatelessWidget {
  const StatusBadge(this.status, this.label, {super.key});
  final String status, label;
  @override
  Widget build(BuildContext context) {
    final icon = switch (status) {
      'RESOLVED' || 'CLOSED' => Icons.check_circle,
      'REJECTED' => Icons.cancel,
      'NEEDS_INFORMATION' => Icons.help,
      'IN_PROGRESS' || 'ASSIGNED' => Icons.construction,
      _ => Icons.schedule,
    };
    return Row(mainAxisSize: MainAxisSize.min, children: [Icon(icon, size: 18), const SizedBox(width: 6), Text(label)]);
  }
}

class Pipeline extends StatelessWidget {
  const Pipeline(this.status, {super.key});
  final String status;
  @override
  Widget build(BuildContext context) {
    final step = switch (status) {
      'RESOLVED' || 'CLOSED' => 3,
      'ASSIGNED' || 'IN_PROGRESS' || 'RESOLUTION_PROPOSED' => 2,
      'ACCEPTED' => 1,
      _ => 0,
    };
    return Row(children: [
      for (final (i, name) in ['Reçu', 'Vérifié', 'Traitement', 'Résolu'].indexed)
        Expanded(
          child: Column(children: [
            Container(height: 6, margin: const EdgeInsets.all(2), color: i <= step ? works : Theme.of(context).colorScheme.outlineVariant),
            Text(name, style: Theme.of(context).textTheme.labelSmall),
          ]),
        ),
    ]);
  }
}

class EmptyState extends StatelessWidget {
  const EmptyState({super.key, required this.icon, required this.text, this.onRetry});
  final IconData icon;
  final String text;
  final VoidCallback? onRetry;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.all(32),
        child: Column(children: [
          Icon(icon, size: 56, color: Theme.of(context).colorScheme.primary),
          const SizedBox(height: 12),
          Text(text, textAlign: TextAlign.center),
          if (onRetry != null) TextButton(onPressed: onRetry, child: const Text('Réessayer')),
        ]),
      );
}

/// Apparition douce, coupée si le système réduit les animations.
class Appear extends StatelessWidget {
  const Appear({super.key, required this.child});
  final Widget child;
  @override
  Widget build(BuildContext context) => TweenAnimationBuilder<double>(
        tween: Tween(begin: 0, end: 1),
        duration: MediaQuery.of(context).disableAnimations ? Duration.zero : const Duration(milliseconds: 350),
        curve: Curves.easeOut,
        builder: (_, v, c) => Opacity(opacity: v, child: Transform.translate(offset: Offset(0, 16 * (1 - v)), child: c)),
        child: child,
      );
}
