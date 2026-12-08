plugins {
    id("com.android.application")
}

android {
    namespace = "top.kimkingv2.frameaudio"
    compileSdk = 36

    defaultConfig {
        applicationId = "top.kimkingv2.frameaudio"
        minSdk = 29
        targetSdk = 35
        versionCode = 1
        versionName = "0.1.0"

        buildConfigField("String", "WEB_APP_URL", "\"https://frame-audio.pages.dev/\"")
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildTypes {
        debug {
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
        }
        release {
            isMinifyEnabled = false
        }
    }
}
