package planner.help.phone

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.io.File
import java.security.KeyStore
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Keeps the key of the planner file (src-tauri/src/vault.rs). The key lies beside the planner, locked with another key that Android's
 * own key store holds and never gives out.
 */
object Vault {
  private external fun give(key: ByteArray?)
  private const val NAME = "help-planner"
  private const val HOW = "AES/GCM/NoPadding"
  private val store by lazy { KeyStore.getInstance("AndroidKeyStore").apply { load(null) } }
  private var given = false

  /** Hands the key to the Rust side. Comes before anything opens the planner. */
  @Synchronized fun open(c: Context) {
    if (given) return
    System.loadLibrary("help_lib")
    val key = runCatching { key(File(c.dataDir, "planner.key")) }.onFailure { android.util.Log.w("help", "the planner's key", it) }.getOrNull()
    give(key)
    given = key != null
  }

  /** A new key, after the old planner was put aside. */
  @Synchronized fun again(c: Context) {
    runCatching { store.deleteEntry(NAME) }
    given = false
    open(c)
  }

  private fun key(file: File): ByteArray {
    if (!file.exists()) {
      val new = ByteArray(32).also { SecureRandom().nextBytes(it) }
      val cipher = Cipher.getInstance(HOW).apply { init(Cipher.ENCRYPT_MODE, holder()) }
      val half = File(file.path + ".half")
      half.outputStream().use { it.write(cipher.iv + cipher.doFinal(new)); it.fd.sync() }
      check(read(half).contentEquals(new)) { "it can't be read back" }
      check(half.renameTo(file)) { "it can't be saved" }
    }
    return read(file)
  }
  private fun read(file: File): ByteArray {
    val all = file.readBytes()
    val cipher = Cipher.getInstance(HOW).apply { init(Cipher.DECRYPT_MODE, store.getKey(NAME, null) as SecretKey, GCMParameterSpec(128, all, 0, 12)) }
    return cipher.doFinal(all, 12, all.size - 12)
  }
  private fun holder(): SecretKey = store.getKey(NAME, null) as SecretKey? ?: KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
    init(KeyGenParameterSpec.Builder(NAME, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
      .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
      .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
      .setKeySize(256)
      .build())
  }.generateKey()
}
