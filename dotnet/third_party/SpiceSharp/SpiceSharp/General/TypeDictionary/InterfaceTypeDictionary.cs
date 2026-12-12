using System;
using System.Collections.Generic;
using System.Linq;

namespace SpiceSharp.General
{
    /// <summary>
    /// An implementation of the <see cref="ITypeDictionary{V}"/> interface that
    /// allows retrieving information using interface types.
    /// </summary>
    /// <remarks>
    /// MatPerfekt: interfaces are resolved on demand (<see cref="TypeIndex{V}"/>) instead of by reflection when adding.
    /// </remarks>
    /// <typeparam name="V">The value type.</typeparam>
    /// <seealso cref="ITypeDictionary{V}" />
    public class InterfaceTypeDictionary<V> : ITypeDictionary<V>
    {
        private readonly TypeIndex<V> _index = new();

        /// <inheritdoc/>
        public IEnumerable<Type> Keys => _index.Keys;

        /// <inheritdoc/>
        public IEnumerable<V> Values => _index.Values;

        /// <inheritdoc/>
        public int Count => _index.Count;

        /// <inheritdoc/>
        public V this[Type key]
        {
            get
            {
                key.ThrowIfNull(nameof(key));
                if (key.IsInterface)
                {
                    var result = _index.Assignable(key, false);
                    if (!result.IsEmpty)
                        return result.Value;
                }
                if (_index.TryGetDirect(key, out var direct))
                    return direct;
                throw new KeyNotFoundException();
            }
        }

        /// <summary>
        /// Adds a value to the dictionary.
        /// </summary>
        /// <param name="key">The key type.</param>
        /// <param name="value">The value.</param>
        /// <exception cref="ArgumentNullException">Thrown if <paramref name="key"/> is <c>null</c>.</exception>
        public void Add(Type key, V value) => _index.Add(key.ThrowIfNull(nameof(key)), value);

        /// <inheritdoc/>
        public bool Remove(Type key, V value) => _index.Remove(key.ThrowIfNull(nameof(key)), value);

        /// <inheritdoc/>
        public IEnumerable<V> GetAllValues(Type key)
        {
            key.ThrowIfNull(nameof(key));
            return key.IsInterface ? _index.Assignable(key, false).Values : Enumerable.Empty<V>();
        }

        /// <inheritdoc/>
        public int GetValueCount(Type key)
        {
            key.ThrowIfNull(nameof(key));
            return key.IsInterface ? _index.Assignable(key, false).Count : 0;
        }

        /// <inheritdoc/>
        public bool TryGetValue(Type key, out V value)
        {
            key.ThrowIfNull(nameof(key));
            if (key.IsInterface)
            {
                var result = _index.Assignable(key, false);
                if (!result.IsEmpty)
                {
                    if (result.IsAmbiguous)
                        throw new AmbiguousTypeException(key);
                    value = result.Value;
                    return true;
                }
            }
            return _index.TryGetDirect(key, out value);
        }

        /// <inheritdoc/>
        public bool ContainsKey(Type key)
        {
            key.ThrowIfNull(nameof(key));
            return (key.IsInterface && !_index.Assignable(key, false).IsEmpty) || _index.TryGetDirect(key, out _);
        }

        /// <inheritdoc/>
        public bool Contains(V value) => _index.ContainsValue(value);

        /// <inheritdoc/>
        public void Clear() => _index.Clear();
    }
}
