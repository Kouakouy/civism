import 'package:flutter/material.dart';
import 'api.dart';
import 'screens.dart';
import 'onboarding.dart';
import 'ui.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final logged = await storage.read(key: 'refresh') != null;
  final seen = await storage.read(key: 'onboarded') != null;
  runApp(MaterialApp(
    title: 'Civism',
    theme: civicTheme(Brightness.light),
    darkTheme: civicTheme(Brightness.dark),
    home: logged ? const HomeScreen() : seen ? const LoginScreen() : const OnboardingScreen(),
  ));
}

