import 'package:flutter/material.dart';
import 'api.dart';
import 'public_map.dart';
import 'screens.dart';
import 'ui.dart';

class OnboardingScreen extends StatefulWidget {
  const OnboardingScreen({super.key});
  @override
  State<OnboardingScreen> createState() => _OnboardingState();
}

class _OnboardingState extends State<OnboardingScreen> {
  final controller = PageController();
  int page = 0;
  bool accepted = false;

  static const pages = [
    (Icons.add_location_alt, 'Signalez une anomalie : déchets, routes, éclairage, caniveaux. Suivez ensuite son traitement.'),
    (Icons.privacy_tip, 'La position sert à situer le problème et l’appareil photo à le montrer. Chaque autorisation vous est demandée au moment utile.'),
    (Icons.gavel, 'Conditions (projet à faire valider) : signalez des faits réels, sans photographier de personnes. Votre numéro sert à vous identifier et n’est jamais publié.'),
  ];

  Future<void> finish(Widget next) async {
    await storage.write(key: 'onboarded', value: 'yes');
    if (mounted) Navigator.pushReplacement(context, MaterialPageRoute(builder: (_) => next));
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        body: SafeArea(
          child: Column(children: [
            Expanded(
              child: PageView(
                controller: controller,
                onPageChanged: (i) => setState(() => page = i),
                children: [
                  for (final (icon, text) in pages)
                    Center(child: SingleChildScrollView(child: Appear(child: EmptyState(icon: icon, text: text)))),
                ],
              ),
            ),
            if (page == 2)
              CheckboxListTile(
                value: accepted,
                onChanged: (v) => setState(() => accepted = v ?? false),
                title: const Text('J’accepte ces conditions'),
              ),
            Padding(
              padding: const EdgeInsets.all(16),
              child: FilledButton(
                onPressed: page < 2
                    ? () => controller.nextPage(duration: const Duration(milliseconds: 300), curve: Curves.easeOut)
                    : accepted ? () => finish(const LoginScreen()) : null,
                child: Text(page < 2 ? 'Continuer' : 'Créer mon compte'),
              ),
            ),
            TextButton(
              onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const PublicMapScreen())),
              child: const Text('Voir la carte sans compte'),
            ),
          ]),
        ),
      );
}
