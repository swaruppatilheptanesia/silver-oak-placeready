import 'package:flutter_test/flutter_test.dart';

import 'package:placeready_mobile/theme.dart';

void main() {
  test('PlaceReady theme builds with the green primary', () {
    final theme = buildPlaceReadyTheme();
    expect(theme.colorScheme.primary, PRColors.primary);
  });
}
