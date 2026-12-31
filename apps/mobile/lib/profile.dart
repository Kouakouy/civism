import 'package:flutter/material.dart';
import 'api.dart';
import 'screens.dart';
import 'ui.dart';

class ProfileScreen extends StatefulWidget {
  const ProfileScreen({super.key});
  @override
  State<ProfileScreen> createState() => _ProfileState();
}

class _ProfileState extends State<ProfileScreen> with Busy {
  final name = TextEditingController();
  String phone = '';
  bool important = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => run(() async {
          important = await storage.read(key: 'notify_important') == 'yes';
          final me = await api('/me') as Map<String, dynamic>;
          setState(() {
            phone = me['phone'] as String;
            name.text = (me['name'] ?? '') as String;
          });
        }));
  }

  Future<void> leave() async {
    await storage.deleteAll();
    if (mounted) {
      Navigator.pushAndRemoveUntil(context, MaterialPageRoute(builder: (_) => const LoginScreen()), (_) => false);
    }
  }

  Future<void> logout() async {
    try {
      await api('/auth/logout', body: {'refreshToken': await storage.read(key: 'refresh')});
    } catch (_) {
      // Déconnexion locale même sans réseau.
    }
    await leave();
  }

  Future<void> remove() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: const Text('Supprimer mon compte ?'),
        content: const Text('Votre numéro et votre nom seront effacés. Vos signalements restent, sans lien avec votre identité. Cette action est définitive.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(dialog, false), child: const Text('Annuler')),
          FilledButton(onPressed: () => Navigator.pop(dialog, true), child: const Text('Supprimer')),
        ],
      ),
    );
    if (ok != true) return;
    await run(() async {
      await api('/me/delete', body: {});
      await leave();
    });
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Mon profil')),
        body: ListView(padding: const EdgeInsets.all(16), children: [
          if (busy) const LinearProgressIndicator(),
          const Appear(child: CircleAvatar(radius: 40, child: Icon(Icons.person, size: 40))),
          const SizedBox(height: 8),
          Text(phone, textAlign: TextAlign.center),
          const SizedBox(height: 16),
          TextField(controller: name, maxLength: 60, decoration: const InputDecoration(labelText: 'Nom')),
          FilledButton(
            onPressed: busy
                ? null
                : () => run(() async {
                      await api('/me', body: {'name': name.text.trim()});
                      say('Profil enregistré.');
                    }),
            child: const Text('Enregistrer'),
          ),
          SwitchListTile(
            title: const Text('Notifications importantes seulement'),
            subtitle: const Text('Précision demandée, rejet, résolution'),
            value: important,
            onChanged: (v) {
              setState(() => important = v);
              storage.write(key: 'notify_important', value: v ? 'yes' : 'no');
            },
          ),
          const ExpansionTile(title: Text('Confidentialité'), children: [
            Padding(
              padding: EdgeInsets.all(16),
              child: Text('Votre identité et votre numéro ne sont jamais publiés. La carte publique ne montre que les signalements vérifiés, sans texte ni photo.'),
            ),
          ]),
          const ExpansionTile(title: Text('Aide'), children: [
            Padding(
              padding: EdgeInsets.all(16),
              child: Text('Choisissez une catégorie, indiquez le lieu, ajoutez une photo puis envoyez. Vous suivez ensuite chaque étape du traitement.'),
            ),
          ]),
          ListTile(leading: const Icon(Icons.logout), title: const Text('Se déconnecter'), onTap: logout),
          ListTile(leading: const Icon(Icons.delete_forever), title: const Text('Supprimer mon compte'), onTap: remove),
        ]),
      );
}
