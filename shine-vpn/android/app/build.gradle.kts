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

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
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
    // Pinned to a BOM whose Material 3 (1.4.0) ships the expressive motion
    // scheme and the expanded shape scale this UI is built on.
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
