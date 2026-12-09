// SPDX-License-Identifier: GPL-3.0-or-later
// The only build plugin is the Android Gradle Plugin. There are no app dependencies at all:
// the app is plain Java on top of the Android platform.
plugins {
    id("com.android.application") version "8.7.3" apply false
}
