# Only leave out what's never called. Names stay as they are, so a crash report can be read as it is.
-dontobfuscate
-keepattributes *Annotation*,SourceFile,LineNumberTable
# Our own code is small, and the web pages call NativeBridge by name
-keep class com.mrweasel.mtgscanner.** { *; }
