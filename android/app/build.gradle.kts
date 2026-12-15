plugins {
    id("com.android.application")
}

dependencies {
    implementation("androidx.webkit:webkit:1.18.0")
}

android {
    namespace = "top.kimkingv2.frameaudio"
    compileSdk = 36

    defaultConfig {
        applicationId = "top.kimkingv2.frameaudio"
        minSdk = 29
        targetSdk = 35
        versionCode = 6
        versionName = "0.1.5"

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
