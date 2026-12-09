// SPDX-License-Identifier: GPL-3.0-or-later
plugins {
    id("com.android.application")
}

android {
    namespace = "com.tech4newbs.apps"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.tech4newbs.apps"
        minSdk = 26
        targetSdk = 35
        // Pass these from the tag, e.g. -PversionName=1.2.3 -PversionCode=10203
        // (code = major * 10000 + minor * 100 + patch). See README.
        versionCode = (findProperty("versionCode") as String?)?.toInt() ?: 1
        versionName = (findProperty("versionName") as String?) ?: "0.1.0-dev"
    }

    // The release key never lives in this repository. It is read from the environment, so the
    // same build file works on your own machine and in GitHub Actions. If the variables are not
    // set, assembleRelease produces an unsigned APK, which is what you want when you are
    // rebuilding the app yourself to compare it with a release.
    signingConfigs {
        create("release") {
            val keystore = System.getenv("T4N_KEYSTORE")
            if (keystore != null) {
                storeFile = file(keystore)
                storePassword = System.getenv("T4N_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("T4N_KEY_ALIAS")
                keyPassword = System.getenv("T4N_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            // Not minified on purpose: the APK stays as readable as the source.
            isMinifyEnabled = false
            isShrinkResources = false
            if (System.getenv("T4N_KEYSTORE") != null) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    // Keep Google's dependency-metadata blob out of the APK (nothing to see there anyway).
    dependenciesInfo {
        includeInApk = false
        includeInBundle = false
    }

    lint {
        checkReleaseBuilds = false
        abortOnError = false
    }
}
