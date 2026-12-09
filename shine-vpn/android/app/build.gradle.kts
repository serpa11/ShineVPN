// Import rather than `java.util.Properties()`: inside a build script `java`
// resolves to the Java plugin extension, so the fully-qualified form fails.
import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

android {
    namespace = "com.shine.vpn"
    // 36 so the current Compose/Material 3 libraries compile; the *runtime*
    // floor is minSdk below.
    compileSdk = 36

    // Read once, outside the android block, so signingConfigs can use it.
    // The file and the keystore it points at are both gitignored.
    val keystoreProperties = Properties().apply {
        val file = rootProject.file("keystore.properties")
        if (file.exists()) file.inputStream().use { load(it) }
    }

    defaultConfig {
        applicationId = "com.shine.vpn"
        // Android 12 and up. Material You dynamic colour and the Material 3
        // expressive components this UI is built on need API 31, and Android
        // 11 has neither, so it is deliberately not supported.
        minSdk = 31
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"

        vectorDrawables { useSupportLibrary = true }
    }

    signingConfigs {
        create("release") {
            storeFile = rootProject.file(
                keystoreProperties.getProperty("storeFile", "shine-release.keystore"),
            )
            storePassword = keystoreProperties.getProperty("storePassword")
            keyAlias = keystoreProperties.getProperty("keyAlias", "shine")
            keyPassword = keystoreProperties.getProperty("keyPassword", storePassword)
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            // A fresh clone has no keystore, so it falls back to the debug key
            // rather than failing outright. Drop keystore.properties next to
            // this file to produce an installable release build.
            signingConfig = if (rootProject.file("keystore.properties").exists()) {
                signingConfigs.getByName("release")
            } else {
                signingConfigs.getByName("debug")
            }
        }
    }

    lint {
        // AGP 8.7.3's bundled lint dies with IncompatibleClassChangeError
        // inside androidx.lifecycle's NonNullableMutableLiveDataDetector: that
        // detector is compiled against a newer Kotlin analysis API than the
        // 2.0.21 this project builds with, so it sees a class where it expects
        // an interface. The crash aborts lintVitalRelease *after* packageRelease,
        // which turns an otherwise successful build into a failure.
        //
        // The detector only inspects LiveData, and this app has none (it is
        // Compose + StateFlow throughout), so switching it off costs nothing.
        // The rest of lint stays enabled.
        disable.add("NullSafeMutableLiveData")
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        compose = true
    }

    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }
}

dependencies {
    // Pinned to a BOM whose Material 3 is 1.4.0, which is the version the
    // shapes and typography here were written against. Material 3's expressive
    // MotionScheme is internal in 1.4.0, so the bounce is declared explicitly
    // in Theme.kt (ShineMotion) instead of being borrowed from the library.
    val composeBom = platform("androidx.compose:compose-bom:2026.06.01")
    implementation(composeBom)

    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.activity:activity-compose:1.9.2")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.6")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.8.6")
    implementation("androidx.navigation:navigation-compose:2.8.2")

    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-graphics")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.material3:material3")
    // Core only: the app uses a handful of glyphs, and pulling in the extended
    // set would add thousands of unused vectors to the APK.
    implementation("androidx.compose.material:material-icons-core")

    // Real WireGuard: embeddable Apache-2.0 library from the WireGuard project.
    // Ships libwg-go.so for every ABI, so no NDK is needed to build.
    implementation("com.wireguard.android:tunnel:1.0.20260102")

    debugImplementation("androidx.compose.ui:ui-tooling")
}
