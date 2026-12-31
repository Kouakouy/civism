# Civism mobile

Depuis `apps/mobile` (les fichiers de `lib/` sont conservés) :

    flutter create --org ci.civism --project-name civism .
    rm test/widget_test.dart
    flutter pub add http flutter_secure_storage geolocator image_picker uuid flutter_map latlong2
    flutter analyze
    flutter run --dart-define=API_URL=http://10.0.2.2:3000/api/v1

`10.0.2.2` vise l'ordinateur depuis l'émulateur Android. Sur un vrai téléphone, utiliser son IP locale.

Android, `android/app/src/main/AndroidManifest.xml`, avant `<application>` :

    <uses-permission android:name="android.permission.INTERNET"/>
    <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION"/>
    <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION"/>

Développement en HTTP seulement, `android/app/src/debug/AndroidManifest.xml` :

    <application android:usesCleartextTraffic="true"/>

iOS, `ios/Runner/Info.plist` : ajouter `NSLocationWhenInUseUsageDescription` et `NSCameraUsageDescription`.
